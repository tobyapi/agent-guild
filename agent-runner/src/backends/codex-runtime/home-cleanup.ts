import { lstat, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { logError } from '../../log.ts';
import { currentOwner, ownerStatus, parseOwner } from './home-owner.ts';

export const AUTH_FILE = 'auth.json';
const STALE_HOME_MS = 24 * 60 * 60 * 1000;
const EXCLUSIVE = { flag: 'wx', mode: 0o600 };

function stale(mtimeNs: bigint, now: number): boolean {
  return mtimeNs <= BigInt(Math.floor(now - STALE_HOME_MS)) * 1_000_000n;
}

async function identity(path: string, now?: number): Promise<string | null> {
  const info = await lstat(path, { bigint: true });
  if (!info.isDirectory() || !info.ino || (now !== undefined && !stale(info.mtimeNs, now))) return null;
  return [path, info.ino, info.birthtimeNs].join('.');
}

// Codex に見せないようホームの隣に置く。印を書き終えてからログイン情報を写す。
export async function markOwner(path: string): Promise<string> {
  const key = await identity(path);
  if (!key) throw new Error('Codex の一時ホームを識別できません');
  await writeFile(key + '.owner', JSON.stringify(currentOwner), EXCLUSIVE);
  return key;
}

async function removeAuth(path: string): Promise<void> {
  // ロック中でも後続の再帰削除で再試行する。書き戻し先には触れない。
  await rm(join(path, AUTH_FILE), { force: true }).catch(() => undefined);
}

export async function removeIsolatedHome(path: string, key: string | undefined): Promise<void> {
  try {
    if (key ? (await identity(path)) !== key : !(await lstat(path)).isDirectory()) return;
    await removeAuth(path);
    // Windows で sqlite などが閉じきらない場合は合計およそ1.5秒再試行する。
    await rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (error) {
    logError('警告: Codex の一時ホームを消せませんでした: ' + path, error);
    // 管理下の root は次回初期化に任せる。終了印が書けなければ所有印を残す。
    if (!key) return;
    try {
      await writeFile(key + '.done', '', EXCLUSIVE);
    } catch {
      return;
    }
  }
  if (key) await rm(key + '.owner', { force: true }).catch(() => undefined);
}

async function mayRemove(marker: string, now: number): Promise<boolean> {
  const info = await lstat(marker, { bigint: true });
  if (!info.isFile() || info.nlink !== 1n || !stale(info.mtimeNs, now)) return false;
  if (marker.endsWith('.done')) return info.size === 0n;
  if (!info.size || info.size > 128n) return false;
  const owner = parseOwner(await readFile(marker, 'utf8'));
  if (!owner || now - owner.startedAt < STALE_HOME_MS) return false;
  return (await ownerStatus(owner)) === 'missing';
}

async function sweepOne(path: string, marker: string, now: number): Promise<void> {
  const key = await identity(path, now);
  if (!key || (marker !== key + '.owner' && marker !== key + '.done')) return;
  // 生存中の別プロセスの開始時刻を調べる間はロックを持たない。
  if (marker.endsWith('.owner') && !(await mayRemove(marker, now))) return;
  // .done と .owner は旧版と同じ排他を共有し、取得後に印と実体を再確認する。
  const lock = key + '.done.lock';
  await writeFile(lock, '', EXCLUSIVE);
  try {
    if (!(await mayRemove(marker, now)) || (await identity(path, now)) !== key) return;
    await removeAuth(path);
    await rm(path, { recursive: true, force: true });
    await rm(marker);
  } finally {
    await rm(lock, { force: true });
  }
}

export async function sweepStaleIsolatedHomes(root: string = tmpdir(), now: number = Date.now()): Promise<void> {
  for (const name of await readdir(root).catch(() => [] as string[])) {
    const match = /^(agent-guild-codex-[a-zA-Z0-9]{6})\.\d+\.\d+\.(?:done|owner)$/.exec(name);
    if (!match?.[1]) continue;
    // 読み取り不能、壊れた印、他の掃除との競合があっても次のホームを点検する。
    await sweepOne(join(root, match[1]), join(root, name), now).catch(() => undefined);
  }
}

let timer: NodeJS.Timeout | undefined;
export function startHomeSweeps(): void {
  if (timer) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    await sweepStaleIsolatedHomes().catch(() => undefined);
    running = false;
  };
  timer = setInterval(() => void tick(), 30 * 60_000).unref();
  void tick();
}
