// macOS で agy に保存済みの Google ログインを読ませる。ログインは agy が go-keyring（/usr/bin/security）で
// キーチェーンに保存しており、HOME の下の Library/Keychains から探す。print モードは --gemini-dir を受け付けないので
// 本物の HOME は渡さず（~/.gemini に会話の記録や設定を書かせない）、一時 HOME にキーチェーンの場所へのリンクだけを置く。
// 渡すのは場所だけで、キーチェーンの中身はこちらでは読まない。ほかの OS では何もしない。

import { lstat, mkdir, symlink, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { AgyHome } from './config.ts';

/** 一時 HOME の中の、キーチェーンの場所（~/Library/Keychains）へのリンク */
const keychainLink = (paths: AgyHome): string => join(paths.home, 'Library', 'Keychains');

/** 一時 HOME に、利用者のキーチェーンの場所へのリンクを置く（macOS だけ） */
export async function shareLoginKeychain(
  paths: AgyHome,
  platform: NodeJS.Platform = process.platform,
  realHome: string = homedir(),
): Promise<void> {
  if (platform !== 'darwin') return;
  await mkdir(join(paths.home, 'Library'), { recursive: true, mode: 0o700 });
  await symlink(join(realHome, 'Library', 'Keychains'), keychainLink(paths));
}

/** キーチェーンへのリンクを外す（一時 HOME を消す前に。リンクの先はたどらない） */
export async function releaseLoginKeychain(paths: AgyHome): Promise<void> {
  const link = keychainLink(paths);
  const found = await lstat(link).catch(() => null);
  if (found?.isSymbolicLink()) await unlink(link);
}

/**
 * macOS でログインを使うとき（キーなし）に継ぐ、キーチェーンの持ち主の名前（USER・LOGNAME）。
 * ほかの OS・キーで動かすとき・名前として妙な値のときは何も継がない
 */
export function keychainUserEnv(
  platform: NodeJS.Platform,
  key: string | null,
  env: NodeJS.ProcessEnv,
): Record<string, string> {
  if (platform !== 'darwin' || key) return {};
  const user = (env.USER || env.LOGNAME)?.trim();
  return user && /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/.test(user) ? { USER: user, LOGNAME: user } : {};
}
