// 利用者の環境に入っている Claude Code の更新（claude update）。人間が更新ボタンを押したときだけ、Dispatcher から呼ばれる。
// 実行するものはここで固定する: 見つけた実行ファイルに引数 update だけを渡し、シェルは通さない。
// SDK の同梱は対象にしない。GUILD_CLAUDE_PATH で指定されたものは、利用者が版を選んでいるので更新しない。

import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { logInfo } from '../../log.ts';
import type { CliUpdateResult } from '../../protocol-backend.ts';
import { overridePath } from '../executables.ts';
import { BackendError, type LoginContext } from '../types.ts';
import { claudeEnv } from './env.ts';
import { claudeNotFound, forgetClaudeVersions, installedClaude } from './executable.ts';
import { loginCommand } from './login.ts';
import { t } from './texts/index.ts';
import { notStarted, retryable, unchanged } from './update-failure.ts';

const VERSION_TIMEOUT_MS = 30_000;
/** 実行ファイルのダウンロードを含むので長めに待つ（Rust はこれより長く待つ） */
const UPDATE_TIMEOUT_MS = 10 * 60_000;
/** 止めたあと、終わりを確かめられるのを待つ上限 */
const KILL_GRACE_MS = 5_000;
/** 読む出力の上限と、そのうちログに残す長さ（どちらも終わりの側） */
const OUTPUT_LIMIT = 64_000;
const LOG_LIMIT = 4_000;

export interface UpdateLookup {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  home?: string;
  timeoutMs?: number;
}

export async function updateClaude(
  { signal }: LoginContext,
  {
    env = process.env,
    platform = process.platform,
    home = homedir(),
    timeoutMs = UPDATE_TIMEOUT_MS,
  }: UpdateLookup = {},
): Promise<CliUpdateResult> {
  if (overridePath(env.GUILD_CLAUDE_PATH) !== undefined) throw new BackendError('internal', t('updatePinned'));
  const find = (): string => {
    const executable = installedClaude(env, platform, home);
    if (executable === null) throw new BackendError('internal', claudeNotFound());
    return executable;
  };
  const options = { env: claudeEnv(env), cwd: home, signal };
  const before = await versionOf(find(), options);
  const { code, output } = await execute(find(), 'update', { ...options, timeoutMs });
  logInfo(`[claude] claude update が終わりました（終了コード ${code}）: ${output.slice(-LOG_LIMIT)}`);
  forgetClaudeVersions();
  // 更新で実行ファイルの場所が変わることがある（npm の cli.js → bin/claude.exe）ので、探し直す
  const after = await versionOf(find(), options);
  if (after !== before) return { status: 'updated', before, after };
  if (code === 0 && /up to date/i.test(output)) return { status: 'latest', version: after };
  throw unchanged(after, output, home);
}

interface ExecuteOptions {
  env: Record<string, string>;
  cwd: string;
  signal: AbortSignal;
  timeoutMs: number;
}

async function versionOf(executable: string, options: Omit<ExecuteOptions, 'timeoutMs'>): Promise<string> {
  const { output } = await execute(executable, '--version', { ...options, timeoutMs: VERSION_TIMEOUT_MS });
  const version = /\d+\.\d+\.\d+/.exec(output)?.[0];
  if (version === undefined) throw retryable(t('updateNoVersion'));
  return version;
}

/** CLI に渡す引数。これ以外は動かさない */
type Argument = 'update' | '--version';

/** 引数1つだけで動かし、終わるまで待つ。時間切れと中断では、子のプロセスごと止める */
function execute(
  executable: string,
  argument: Argument,
  { env, cwd, signal, timeoutMs }: ExecuteOptions,
): Promise<{ code: number | null; output: string }> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = launch(executable, argument, env, cwd);
    let output = '';
    const collect = (chunk: Buffer): void => {
      output = (output + chunk.toString('utf8')).slice(-OUTPUT_LIMIT);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    let stopped: Error | undefined;
    const stop = (reason: Error): void => {
      stopped ??= reason;
      killTree(child.pid);
      // 止めきれなくても、待っている実行をいつまでも止めない
      setTimeout(() => settle(() => reject(reason)), KILL_GRACE_MS).unref();
    };
    const abort = (): void => stop(new BackendError('cancelled', 'cancelled'));
    const timer = setTimeout(() => stop(retryable(t('updateTimedOut'), 'timeout')), timeoutMs);
    signal.addEventListener('abort', abort, { once: true });
    const settle = (finish: () => void): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      finish();
    };
    child.once('error', (error) => settle(() => reject(notStarted(error))));
    child.once('close', (code) => settle(() => (stopped ? reject(stopped) : resolve({ code, output }))));
  });
}

/** 壊れた実行ファイルなどでは、spawn が error イベントではなくその場で例外を投げる */
function launch(executable: string, argument: Argument, env: Record<string, string>, cwd: string) {
  const [file, ...args] = loginCommand(executable);
  try {
    return spawn(file, [...args, argument], {
      env,
      cwd,
      shell: false,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    throw notStarted(error);
  }
}

/** npm などの子も残さず止める */
function killTree(pid: number | undefined): void {
  if (pid === undefined) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // すでに終わっている
  }
}
