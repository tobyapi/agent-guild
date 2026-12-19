// agy の print モード（agy --print）での1回の会話。発言は標準入力に、経過と結果は標準出力に stream-json（1行1件の JSON）で流れる。
// 専用エージェントが使われていること（init の agent）を確かめ、渡していない道具の呼び出しを見たら実行を止める。
// ファイルを読む道具は、agy の設定（作業場所の外は触らない）に加えて、ここでも読む場所を確かめる（二重の止め）。

import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { isObject, redact, type Json } from '../acp/connection.ts';
import { activity } from '../describe.ts';
import { BackendError, classifyErrorText, isInside, type RunContext } from '../types.ts';
import { AGY_AGENT, AGY_READ_TOOL, AGY_SEARCH_TOOL } from './config.ts';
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
  /** ファイルを読んでよいフォルダ（実際のパス）。読む道具がこの外を指したら止める */
  readRoots: readonly string[];
  /** 秘密の値（出力に出たら止める） */
  secrets: readonly string[];
}

interface PrintState {
  result: Json | null;
  failure: Error | null;
  stderr: string;
  /** 読む場所を確かめて通した読む道具の手順（step_index） */
  checkedReads: Set<unknown>;
}

const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

const parameters = (step: Json): Json | null =>
  isObject(step.tool_info) && isObject(step.tool_info.parameters) ? step.tool_info.parameters : null;

/** 読む道具の引数のうち場所を指すもの（Path・AbsolutePath・file_path など。名前は版で変わるので広く拾う） */
const PATH_KEY = /path|file|dir|target|uri/i;

/** 場所の形として通さないもの（空・制御文字・UNC・NTFS の別ストリームや URI の「:」） */
const oddForm = (path: string): boolean =>
  !path ||
  [...path].some((char) => char.charCodeAt(0) < 0x20) ||
  /^[\\/]{2}/.test(path) ||
  path.replace(/^[A-Za-z]:/, '').includes(':');

/** 秘密を入れがちな名前（.env・鍵・アプリのデータベース）。作業場所の中でも読ませない（api/read.ts と同じ並び） */
const secretName = (path: string): boolean =>
  path
    .split(/[\\/]/)
    .some((part) =>
      /^(?:\.env(?:\..*)?|id_(?:rsa|dsa|ecdsa|ed25519).*|guild\.db(?:[-.].*)?)$|\.(?:pem|key|p12|pfx)$/i.test(
        part.replace(/[. ]+$/, ''),
      ),
    );

/** path を読んでよいか。相対パスは、どの起点から解いても読んでよいフォルダの中に収まるときだけ */
function readable(path: string, roots: readonly string[]): boolean {
  if (roots.length === 0 || oddForm(path) || secretName(path)) return false;
  const targets = isAbsolute(path) ? [resolve(path)] : roots.map((root) => resolve(root, path));
  return targets.every((target) => {
    if (!roots.some((root) => isInside(target, root))) return false;
    let actual: string;
    try {
      actual = realpathSync.native(target);
    } catch {
      // ないファイルは読めない（agy の側で失敗する）
      return true;
    }
    // リンクで外を指していないか
    return roots.some((root) => isInside(actual, root)) && !secretName(actual);
  });
}

/** 読む道具の引数から場所を集める。場所の引数が文字列でなければ null（分からない形） */
function pathArguments(step: Json): string[] | null {
  const paths: string[] = [];
  for (const [key, value] of Object.entries(parameters(step) ?? {})) {
    if (!PATH_KEY.test(key)) continue;
    const values: unknown[] = Array.isArray(value) ? value : [value];
    if (!values.every((item): item is string => typeof item === 'string')) return null;
    paths.push(...values);
  }
  return paths;
}

/** 読む道具の場所を確かめる。場所の引数が分からないときも止める側に倒す */
function readFailure(step: Json, spec: AgyPrint, state: PrintState, context: RunContext): Error | null {
  const outside = (): Error => new BackendError('unsupported_permission', t('readOutside'));
  const paths = pathArguments(step);
  if (paths === null) return outside();
  const index = step.step_index;
  // 引数のない経過（終わりの知らせなど）は、同じ手順の場所を確かめて通したあとだけ通す
  if (paths.length === 0) return index !== undefined && state.checkedReads.has(index) ? null : outside();
  if (!paths.every((path) => readable(path, spec.readRoots))) return outside();
  if (index !== undefined) state.checkedReads.add(index);
  if (step.state === 'ACTIVE') context.onActivity(activity.readFile(paths[0] ?? ''));
  return null;
}

/** 道具の経過（step_update）。渡していない道具・読んでよい場所の外を読む道具なら失敗を返す */
function toolFailure(step: Json, spec: AgyPrint, state: PrintState, context: RunContext): Error | null {
  const name = typeof step.tool_name === 'string' ? step.tool_name : null;
  if (name === null)
    return step.step_type === 'tool' ? new BackendError('unsupported_permission', t('toolBlocked')) : null;
  if (!spec.allowedTools.includes(name)) return new BackendError('unsupported_permission', t('toolBlocked'));
  if (name === AGY_READ_TOOL) return readFailure(step, spec, state, context);
  if (name === AGY_SEARCH_TOOL && step.state === 'ACTIVE') {
    const info = parameters(step) ?? {};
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
    return toolFailure(step, spec, state, context);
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
    const state: PrintState = { result: null, failure: null, stderr: '', checkedReads: new Set() };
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
