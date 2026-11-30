// 通常の Codex 実行に、利用者の config.toml・Apps・plugins・MCP サーバーを持ち込まないための専用 CODEX_HOME。
// デスクトップ認証ではログインだけを保つため auth.json だけを写し、API キー認証ではファイルを何も写さない。

import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const AUTH_FILE = 'auth.json';

export type IsolatedCodexEnvironment = Record<string, string> & { CODEX_HOME: string };

function configuredCodexHome(env: Readonly<Record<string, string>>): string {
  return env.CODEX_HOME || join(homedir(), '.codex');
}

async function copyDesktopAuth(sourceHome: string, isolatedHome: string): Promise<void> {
  try {
    await copyFile(join(sourceHome, AUTH_FILE), join(isolatedHome, AUTH_FILE));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

/** action の間だけ、利用者の設定から隔離した CODEX_HOME を使う。終わり方にかかわらず残りを消す。 */
export async function withIsolatedCodexHome<T>(
  env: Readonly<Record<string, string>>,
  action: (isolatedEnv: IsolatedCodexEnvironment) => Promise<T>,
): Promise<T> {
  const sourceHome = configuredCodexHome(env);
  const isolatedHome = await mkdtemp(join(tmpdir(), 'agent-guild-codex-'));
  try {
    // API キー方式はファイルの認証を使わない。デスクトップ方式だけ既存のログインを引き継ぐ。
    if (!env.OPENAI_API_KEY?.trim()) await copyDesktopAuth(sourceHome, isolatedHome);
    return await action({ ...env, CODEX_HOME: isolatedHome });
  } finally {
    await rm(isolatedHome, { recursive: true, force: true });
  }
}
