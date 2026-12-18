// agy の print モード（agy --print）での1回の会話。発言は標準入力に、経過と結果は標準出力に stream-json（1行1件の JSON）で流れる。
// 専用エージェントが使われていること（init の agent）を確かめ、渡していない道具の呼び出しを見たら実行を止める。

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { isObject, redact, type Json } from '../acp/connection.ts';
import { activity } from '../describe.ts';
import { BackendError, classifyErrorText, type RunContext } from '../types.ts';
import { AGY_AGENT, AGY_SEARCH_TOOL } from './config.ts';
import { t } from './texts.ts';

export interface AgyPrint {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
  prompt: string;
  model: string;
  /** 呼んでよい道具の名前（これ以外を呼んだら止める） */
  allowedTools: readonly string[];
  /** 秘密の値（出力に出たら止める） */
  secrets: readonly string[];
}

interface PrintState {
  result: Json | null;
  failure: Error | null;
  stderr: string;
}

const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

/** 道具の経過（step_update）。渡していない道具なら失敗を返す */
function toolFailure(step: Json, spec: AgyPrint, context: RunContext): Error | null {
  const name = typeof step.tool_name === 'string' ? step.tool_name : null;
  if (name === null)
    return step.step_type === 'tool' ? new BackendError('unsupported_permission', t('toolBlocked')) : null;
  if (!spec.allowedTools.includes(name)) return new BackendError('unsupported_permission', t('toolBlocked'));
  if (name === AGY_SEARCH_TOOL && step.state === 'ACTIVE') {
    const info = isObject(step.tool_info) && isObject(step.tool_info.parameters) ? step.tool_info.parameters : {};
    context.onActivity(activity.webSearch(typeof info.query === 'string' ? info.query : ''));
  }
  return null;
}

/** 1件の出力を読む。止めるべきなら失敗を返す */
function readEvent(message: Json, spec: AgyPrint, state: PrintState, context: RunContext): Error | null {
  if (message.event === 'init') {
    const agent = isObject(message.init) ? message.init.agent : undefined;
    return agent === AGY_AGENT ? null : new BackendError('unsupported_permission', t('agentNotApplied'));
  }
  if (message.event === 'step_update' && isObject(message.step_update)) {
    const step = message.step_update;
    if (step.step_type === 'agent_response' && step.state === 'ACTIVE') context.onActivity(activity.writing());
    return toolFailure(step, spec, context);
  }
  if (message.event === 'result' && isObject(message.result)) state.result = message.result;
  return null;
}

/** 結果（result）から本文を取り出す。失敗の結果は BackendError にする */
function finish(spec: AgyPrint, state: PrintState, code: number | null, context: RunContext): string {
  const { result } = state;
  if (result === null) {
    const detail = redact(state.stderr.trim().slice(-300), spec.secrets);
    throw new BackendError(classifyErrorText(detail), t('exited', { code: String(code), detail }));
  }
  if (result.status !== 'SUCCESS') {
    const raw = typeof result.error === 'string' ? result.error : JSON.stringify(result.error ?? result.status);
    const detail = redact(raw, spec.secrets).slice(0, 300);
    throw new BackendError(classifyErrorText(detail), t('failed', { detail }));
  }
  if (isObject(result.usage))
    context.onUsage({
      model: spec.model,
      inputTokens: count(result.usage.input_tokens),
      outputTokens: count(result.usage.output_tokens),
    });
  return typeof result.response === 'string' ? result.response.trim() : '';
}

/** agy を1回起動して発言を渡し、最終の文章を返す */
export function runAgyPrint(spec: AgyPrint, context: RunContext): Promise<string> {
  return new Promise((resolve, reject) => {
    const state: PrintState = { result: null, failure: null, stderr: '' };
    const child = spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      env: spec.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const stop = (error: Error): void => {
      if (state.failure) return;
      state.failure = error;
      child.kill('SIGKILL');
    };
    const abort = (): void => stop(new BackendError('cancelled', 'cancelled'));
    context.signal.addEventListener('abort', abort, { once: true });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      state.stderr = (state.stderr + chunk).slice(-4000);
    });
    createInterface({ input: child.stdout }).on('line', (line) => {
      if (spec.secrets.some((secret) => secret && line.includes(secret))) {
        stop(new BackendError('internal', t('secretLeaked')));
        return;
      }
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      const failure = isObject(message) ? readEvent(message, spec, state, context) : null;
      if (failure) stop(failure);
    });
    child.on('error', (error) => stop(error));
    child.stdin.on('error', (error) => stop(error));
    child.on('close', (code) => {
      context.signal.removeEventListener('abort', abort);
      try {
        if (state.failure) throw state.failure;
        resolve(finish(spec, state, code, context));
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
    context.onUsage({ model: spec.model });
    child.stdin.end(JSON.stringify({ event: 'user', message: { content: spec.prompt } }) + '\n');
  });
}
