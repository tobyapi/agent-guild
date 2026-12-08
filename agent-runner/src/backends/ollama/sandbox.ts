import { mkdir, realpath } from 'node:fs/promises';
import { resolve } from 'node:path';
import { commandSandboxReady } from '../command-sandbox.ts';
import { BackendError, isInside, type RunRequest } from '../types.ts';
import { seatbeltAvailable } from '../command-sandbox/macos-seatbelt.ts';
import { macosProfile } from '../command-sandbox/macos-profile.ts';

export function seatbeltProfile(request: RunRequest, workspace: string, readable: string[], stateDir: string): string {
  const { writeFiles } = request.permissions;
  return macosProfile({
    readable: [workspace, ...readable],
    writable: writeFiles ? [workspace] : [],
    protectedState: stateDir,
    metadataEverywhere: true,
  });
}

/** 道具を動かす準備。isolated なら Seatbelt、それ以外はランナー内のファイル検査で守る。 */
export interface Prepared {
  profile: string;
  workspace: string;
  isolated: boolean;
}

/** Seatbelt（macOS）で、ファイル操作・コマンド・PC 全体への書き込みをまとめて閉じ込められるか */
export function canIsolate(): boolean {
  return process.platform === 'darwin' && seatbeltAvailable();
}

/** On macOS the file tools require Seatbelt, including the MEMORY.md exception. */
export function canUseFileTools(): boolean {
  return process.platform !== 'darwin' || canIsolate();
}

/**
 * コマンドを OS の隔離の中で動かせるか: macOS は Seatbelt、Windows は共通の隔離（command-sandbox.ts。MXC）が
 * 使えると確かめ済みのとき。どちらもなければコマンドを使わない
 */
export function canRunCommands(): boolean {
  return process.platform === 'darwin' ? canIsolate() : commandSandboxReady();
}

/** Seatbelt のない OS ではファイルをランナー内で検査し、コマンドは Windows の隔離内で動かす。 */
async function unisolated(request: RunRequest): Promise<Prepared> {
  const workspace = await realpath(request.workspace);
  if (isInside(workspace, resolve(request.stateDir)))
    throw new BackendError('bad_request', '作業場所と管理領域が重なっています');
  return { profile: '', workspace, isolated: false };
}

/** 制限を適用できなければ実行しない。フォールバックして通常のシェルを起動しない。 */
export async function sandbox(request: RunRequest): Promise<Prepared> {
  if (!canIsolate()) return unisolated(request);
  await mkdir(request.stateDir, { recursive: true });
  const workspace = await realpath(request.workspace);
  const readable = await Promise.all(request.readableDirs.map((path) => realpath(path)));
  // stateDir は実行準備時点で存在する管理領域。
  const stateDir = await realpath(request.stateDir);
  if (isInside(workspace, stateDir)) throw new BackendError('bad_request', '作業場所と管理領域が重なっています');
  const profile = seatbeltProfile(request, workspace, [...readable, await realpath(process.execPath)], stateDir);
  return { profile, workspace, isolated: true };
}
