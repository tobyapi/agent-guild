// 役割の範囲でコマンドを動かす（共通の隔離の中）。どのバックエンドでも同じ範囲になるように、依頼（RunRequest）から決める:
// 書けるのは作業場所だけ（書き込みの権限がある役割）、読めるのは作業場所・相談元などの読み取りフォルダ・道具のフォルダだけ。
// 役割が PC 全体の読み取りを許していても、コマンドには広げない（秘密のファイル名の除外を、コマンドでは守れないため。
// 広く読むのは、秘密の場所を除けるファイル道具の役目）。通信は既定でできない。
// 信頼モード（commandNetworkMode が dev）のときだけ、開発用のサイトへの通信をプロキシ（./egress-proxy.ts）経由で開ける。

import { mkdir, realpath } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { managedMacPath } from '../secret-roots/macos-managed.ts';
import { commandSandboxReady, runInSandbox } from '../command-sandbox.ts';
import { BackendError, isInside, optionChoice, type RunRequest } from '../types.ts';
import { startEgressProxy } from './egress-proxy.ts';
import { devToolPaths } from './network.ts';
import type { CommandScope } from './policy.ts';

/** backendOptions の信頼モードのキー（Claude の作業者だけ。docs/command-sandbox.md「信頼モード」） */
export const COMMAND_NETWORK_OPTION = 'commandNetwork';
/** off: 通信なし（既定） / dev: 開発用のサイトだけ（プロキシ経由） */
export const COMMAND_NETWORK_CHOICES = ['off', 'dev'] as const;
export type CommandNetworkChoice = (typeof COMMAND_NETWORK_CHOICES)[number];

/**
 * 信頼モードを付けられる権限の組（作業者の役割）。PC 全体の書き込み（writeAnywhere）を含める: それを持つ役割は既にホストを
 * 書き換えられるので、通信を足しても信頼の段は上がらない。持たない役割に通信を足すと、読めるものを外へ出す道が新しくできる
 */
const WORKER_PERMISSIONS = [
  'readFiles',
  'writeFiles',
  'writeAnywhere',
  'webFetch',
  'webSearch',
  'runCommands',
] as const;

/**
 * この依頼のコマンドの通信。応える本人の権限が作業者の組を満たし、かつ本人の設定が dev のときだけ dev。
 * 保存された値に関係なく、それ以外はすべて off（相談先の専門家などには広がらない。判定はプロンプトに頼らずここで行う）
 */
export function commandNetworkMode(request: Pick<RunRequest, 'permissions' | 'options'>): CommandNetworkChoice {
  if (process.platform === 'darwin') return 'off';
  if (!WORKER_PERMISSIONS.every((key) => request.permissions[key])) return 'off';
  return optionChoice(request.options, COMMAND_NETWORK_OPTION, COMMAND_NETWORK_CHOICES) ?? 'off';
}

export interface RoleCommandOptions {
  signal: AbortSignal;
  /** 1回のコマンドの時間切れ */
  timeoutMs: number;
  /** 出力の上限バイト数（超えたら止める） */
  outputLimit: number;
  /** readableDirs のほかに読ませる場所（スキルの展開先など。なければ飛ばす） */
  extraReadable?: readonly string[];
  /** 信頼モード（commandNetwork）を読むか。提供するバックエンド（Claude）だけが true にする。既定は読まない（= 通信なし） */
  allowNetwork?: boolean;
}

/** 実在するものだけ、リンクを解決して返す */
async function existing(paths: readonly string[]): Promise<string[]> {
  const resolved = await Promise.all(paths.map((path) => realpath(path).catch(() => null)));
  return resolved.filter((path): path is string => path !== null);
}

/**
 * 信頼モードの範囲（プロキシの URL を除く）: Rust の toolchain を読み取りだけで見せ、CARGO_HOME は作業場所の中に置く
 * （実行をまたいで残る）。利用者の cargo の資格情報は、名前も見せない。認証は渡さない
 */
async function devScope(scope: CommandScope, workspace: string): Promise<CommandScope> {
  const paths = devToolPaths(process.env, workspace);
  await mkdir(paths.cargoHome, { recursive: true });
  const [rustup] = await existing([paths.rustupHome]);
  const credentials = await existing(paths.cargoCredentials);
  return {
    ...scope,
    readable: rustup ? [...scope.readable, rustup] : scope.readable,
    denied: [...(scope.denied ?? []), ...credentials],
    env: {
      RUSTUP_HOME: paths.rustupHome,
      CARGO_HOME: paths.cargoHome,
      GIT_TERMINAL_PROMPT: '0',
      GCM_INTERACTIVE: 'never',
    },
  };
}

async function commandReadDirs(
  request: RunRequest,
  workspace: string,
  physicalState: string,
  extras: readonly string[] = [],
): Promise<string[]> {
  if (process.platform !== 'darwin') return existing([...request.readableDirs, ...extras]);
  const canonical = { ...request, dataRoot: await realpath(request.dataRoot), stateDir: physicalState };
  if (managedMacPath(canonical, workspace, true))
    throw new BackendError('unsupported_permission', '管理領域と重なる作業場所でコマンドは実行できません');
  if (!request.permissions.readFiles) return [];
  const dirs = await existing(request.readableDirs);
  const allowed = dirs.filter((dir) => !managedMacPath(canonical, dir, true));
  if (!request.permissions.skills) return allowed;
  // A staged skill directory may live under state. Only grant its original physical
  // location, never the state root or a destination introduced by a link.
  for (const extra of extras) {
    const expected = resolve(physicalState, relative(request.stateDir, extra));
    if (expected === physicalState || !isInside(expected, physicalState)) continue;
    const physical = await realpath(extra).catch(() => null);
    if (physical === expected) allowed.push(physical);
  }
  return allowed;
}

/** command は Windows PowerShell の文。戻り値は `exit=<終了コード>\n<出力>`。隔離を使えない PC では実行しない */
export async function runRoleCommand(
  request: RunRequest,
  command: string,
  options: RoleCommandOptions,
): Promise<string> {
  if (!request.permissions.runCommands || !commandSandboxReady()) {
    throw new BackendError('unsupported_permission', 'この PC ではコマンドを隔離できないので、実行しません');
  }
  await mkdir(request.stateDir, { recursive: true });
  const [workspace, stateDir] = await Promise.all([realpath(request.workspace), realpath(request.stateDir)]);
  const blind = process.platform === 'darwin' && !request.permissions.readFiles;
  const readable = await commandReadDirs(request, workspace, stateDir, options.extraReadable);
  const canWrite = request.permissions.writeFiles;
  const scope: CommandScope = {
    cwd: workspace,
    // 書き込みの権限がない役割では、作業場所も読み取りだけ（MEMORY.md の例外はファイル道具だけのもの）
    writable: canWrite ? [workspace] : [],
    readable: canWrite || blind ? readable : [workspace, ...readable],
    ...(blind ? { writeOnly: true } : {}),
    // 管理領域の中に、隔離の中専用のホームを置く（実行のたびに Rust が管理領域ごと作り直す）
    home: join(stateDir, 'command-home'),
  };
  const sandboxOptions = {
    signal: options.signal,
    timeoutMs: options.timeoutMs,
    outputLimit: options.outputLimit,
    stateDir,
  };
  if (options.allowNetwork !== true || commandNetworkMode(request) !== 'dev') {
    return runInSandbox(scope, command, sandboxOptions);
  }
  // プロキシはこの1回のコマンドの間だけ動かす（中断・時間切れ・失敗でも止める）
  const proxy = await startEgressProxy({ signal: options.signal });
  try {
    const trusted = await devScope(scope, workspace);
    return await runInSandbox({ ...trusted, network: { mode: 'proxy', proxyUrl: proxy.url } }, command, sandboxOptions);
  } finally {
    await proxy.close();
  }
}
