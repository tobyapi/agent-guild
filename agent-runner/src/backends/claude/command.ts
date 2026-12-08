// 隔離の中で動くコマンドの道具（mcp__guild__run_command）。Claude 内蔵の Bash は認証環境を継ぐので渡さず、
// コマンドを許す役割にはこの道具を渡す（rules.ts の commandMode が sandbox のとき）。
// 実行は共通の隔離（../command-sandbox/role-command.ts）: 書けるのは作業フォルダだけで、通信は既定でできない
// （作業者が信頼モードを付けたときだけ、開発用のサイトへプロキシ経由で通す）。

import { tool } from '@anthropic-ai/claude-agent-sdk';
import { join } from 'node:path';
import { z } from 'zod';
import { commandNetworkMode, runRoleCommand } from '../command-sandbox/role-command.ts';
import { BackendError, type RunRequest } from '../types.ts';
import { PLUGIN_NAME } from './plugin.ts';
import { POST_SERVER, type PostResult } from './post.ts';

/** allowedTools に入れる名前（投稿と同じ guild サーバーの道具） */
export const COMMAND_TOOL = `mcp__${POST_SERVER}__run_command`;

/** 1回のコマンドの時間切れ（テストやビルドを待てる長さ） */
const COMMAND_TIMEOUT_MS = 120_000;
/** 出力の上限（超えたら止めて、エラーとして返す） */
const OUTPUT_LIMIT = 64 * 1024;

const NETWORK_OFF = '隔離の中で動くので、ネットワークは使えません。';
/** 信頼モード（commandNetwork が dev）のとき。通せる先と、通らないものをはっきり書く */
const NETWORK_DEV =
  '隔離の中で動きます。通信は、開発用のサイト（GitHub の git、Rust のクレートと配布元）へのプロキシ経由の HTTPS だけです' +
  '（git ls-remote・git fetch・cargo fetch・rustup show など。gh コマンド・cargo publish・そのほかのサイトは通りません。' +
  '認証は渡していないので push はできません）。CARGO_HOME は作業フォルダの .cargo-home で、Rust の toolchain は読み取りだけです。';

const description = (network: string): string =>
  (process.platform === 'darwin'
    ? 'macOS の /bin/sh で単一のコマンドを実行します（例: exec /bin/cat result.txt）。パイプと子プロセスは使えません。'
    : 'Windows PowerShell のコマンドを、作業フォルダで実行します（例: git status、npm test、node script.js、Get-ChildItem）。') +
  network +
  '書き込めるのは作業フォルダの中だけで、読めるのは作業フォルダと、' +
  '相談元などの読み取りフォルダだけです（そのほかの場所のファイルは Read・Grep・Glob で読んでください）。' +
  'ホームフォルダは隔離の中専用で、利用者の設定（git の名前とメールアドレスなど）は入っていません。' +
  '1回 120 秒まで、出力は 64KB までです。';

/** この依頼で渡す道具の説明（通信の有無で変える） */
export function commandDescription(request: Pick<RunRequest, 'permissions' | 'options'>): string {
  if (process.platform === 'darwin' && !request.permissions.readFiles) {
    return (
      'macOS の単一コマンドを実行します。作業場所と共有ファイルの内容は読めません。' +
      (request.permissions.writeFiles ? '作業場所への書き込みは許可されています。' : '空の一時フォルダで実行します。') +
      NETWORK_OFF
    );
  }
  return description(commandNetworkMode(request) === 'dev' ? NETWORK_DEV : NETWORK_OFF);
}

const failed = (text: string): PostResult => ({ content: [{ type: 'text', text }], isError: true });

/** コマンドを隔離の中で動かし、終了コードと出力を返す（動かせなかったときはエラーとして返す。人間には聞かない） */
export async function handleCommand(request: RunRequest, command: string, signal: AbortSignal): Promise<PostResult> {
  if (command.trim() === '') return failed('実行するコマンドが空です。');
  try {
    const result = await runRoleCommand(request, command, {
      signal,
      timeoutMs: COMMAND_TIMEOUT_MS,
      outputLimit: OUTPUT_LIMIT,
      // スキルの付属ファイル（スクリプトなど）も読めるようにする
      extraReadable: [join(request.stateDir, PLUGIN_NAME)],
      // 信頼モードを提供するのは Claude だけ（作業者の組と設定の判定は role-command.ts）
      allowNetwork: true,
    });
    const match = /^exit=(-?\d+|null)\n([\s\S]*)$/.exec(result);
    const output = match?.[2]?.trim() ?? '';
    return { content: [{ type: 'text', text: `終了コード: ${match?.[1] ?? '不明'}\n${output || '（出力なし）'}` }] };
  } catch (error) {
    const reason = error instanceof BackendError ? error.message : '隔離の中で起動できませんでした';
    return failed(`コマンドを実行できませんでした: ${reason}`);
  }
}

/** guild サーバーに足す道具の定義 */
export function commandTool(request: RunRequest, signal: AbortSignal) {
  const schema = {
    command: z
      .string()
      .describe(
        process.platform === 'darwin' ? '実行する /bin/sh の単一コマンド' : '実行する Windows PowerShell のコマンド',
      ),
  };
  return tool('run_command', commandDescription(request), schema, ({ command }) =>
    handleCommand(request, command, signal),
  );
}
