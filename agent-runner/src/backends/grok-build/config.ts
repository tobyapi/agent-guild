// Grok Build（xAI のコーディングエージェント CLI「grok」）を ACP で起動するための設定: 実行ファイルの場所・環境変数・
// システムプロンプト・履歴の後片付け。呼び出し方は公式の手順（https://docs.grok.com/build/cli/headless-scripting の ACP の例と、
// CLI に同梱の docs/user-guide/15-agent-mode.md）に合わせる。

import { execFile } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, win32 } from 'node:path';
import { promisify } from 'node:util';
import { withoutSecrets } from '../agent-env.ts';
import { findInDirs, overridePath, pathDirs } from '../executables.ts';

/** 実行ファイルの指定（テスト・利用者の上書き用） */
export const GROK_BUILD_PATH_ENV = 'GUILD_GROK_BUILD_PATH';
/** API キーの環境変数（設定画面で保存したものを優先する） */
export const GROK_BUILD_KEY_ENV = 'XAI_API_KEY';
/** ACP の認証方式: 保存済みのログイン（grok login）と API キー */
export const AUTH_CACHED = 'cached_token';
export const AUTH_API_KEY = 'xai.api_key';
/** ACP の起動の引数 */
export const GROK_BUILD_ARGS: readonly string[] = ['agent', 'stdio'];
/**
 * 終わったセッションを消す ACP の拡張メソッド（grok の履歴に残さない）。grok が TUI の履歴の削除に使うもので、
 * 手順書の拡張メソッドの表にはない（2.0.21 で確認）。なくなっていたら、セッションが履歴に残るだけ
 */
export const GROK_BUILD_FORGET = '_x.ai/session/delete';

const exec = promisify(execFile);

/** grok の設定と履歴の場所（$GROK_HOME。既定は ~/.grok） */
export function grokHome(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  const path = platform === 'win32' ? win32 : { join };
  return env.GROK_HOME?.trim() || path.join(homedir(), '.grok');
}

/** 公式のインストーラーが入れる場所（$GROK_HOME/bin。macOS・Linux は ~/.local/bin にもリンクを置く） */
function installDirs(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string[] {
  const path = platform === 'win32' ? win32 : { join };
  const dirs = [path.join(grokHome(env, platform), 'bin')];
  return platform === 'win32' ? dirs : [...dirs, join(homedir(), '.local', 'bin')];
}

/** grok を探す: GUILD_GROK_BUILD_PATH → PATH → 公式のインストール先。見つからなければ null */
export function findGrokBuild(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string | null {
  const override = overridePath(env[GROK_BUILD_PATH_ENV]);
  if (override !== undefined) return override;
  const names = platform === 'win32' ? ['grok.exe'] : ['grok'];
  return findInDirs([...pathDirs(env), ...installDirs(env, platform)], names);
}

/** grok --version の出力が Grok Build のものか（「grok 2.1.0 (abc123)」の形。同じ名前の別のコマンドを起動しないため） */
export function isGrokBuildVersion(output: string): boolean {
  return /^grok \d+\.\d+\.\d+/.test(output.trim());
}

/** 見つけた実行ファイルが Grok Build かを確かめる */
export async function isGrokBuild(executable: string): Promise<boolean> {
  try {
    const { stdout } = await exec(executable, ['--version'], { timeout: 10_000, windowsHide: true });
    return isGrokBuildVersion(stdout);
  } catch {
    return false;
  }
}

/**
 * grok に渡す環境変数。保存済みのログインと設定（~/.grok）を使うので利用者の環境を継ぐが、秘密らしい変数は除く
 * （API キーは渡すと決めたものだけ）。更新の確認は止め、使わせない道具（書き込み・Web 閲覧・サブエージェント）は公式の変数で切る。
 * モデルは環境変数ではなく、ACP のセッションの設定で固定する
 */
export function grokBuildEnv(key: string | null, env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  return {
    ...withoutSecrets(env, () => false),
    NO_COLOR: '1',
    GROK_DISABLE_AUTOUPDATER: '1',
    GROK_SUBAGENTS: '0',
    GROK_WRITE_FILE: '0',
    GROK_WEB_FETCH: '0',
    ...(key ? { [GROK_BUILD_KEY_ENV]: key } : {}),
  };
}

/**
 * Grok Build に渡すシステムプロンプト。ACP の session/new の _meta.systemPromptOverride で、CLI の既定の
 * システムプロンプト（コーディング支援の人格）と置き換える（手順書の「Session _meta options」）。
 * 発言の先頭に置く方法では、既定の人格が勝って名前や口調が守られなかった（2.0.21 で確認）。
 * ただし Cursor のログインの grok-4.7 などは置き換えを受け付けない（grok が警告を出す。状態の確認で知らせる）
 */
export function grokBuildSystemPrompt(systemPrompt: string): string {
  return [systemPrompt, '', 'You have no tools in this conversation: answer with text only.'].join('\n');
}

/**
 * 作業フォルダごとの発言の履歴（$GROK_HOME/sessions/<URL エンコードした作業フォルダ>/prompt_history.jsonl）を消す。
 * 会話ごとに作る一時フォルダの分だけを消す（名前の付け方は手順書の「Storage Layout」。合わなければ何も消さない）
 */
export async function removePromptHistory(cwd: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const dir = join(grokHome(env), 'sessions', encodeURIComponent(cwd));
  await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
