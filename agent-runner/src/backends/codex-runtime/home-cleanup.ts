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

async function identity(path: string) {
  const info = await lstat(path, { bigint: true });
  if (!info.isDirectory() || !info.ino) return null;
  return { key: [path, info.ino, info.birthtimeNs].join('.'), mtimeNs: info.mtimeNs };
}

// Codex に見せないようホームの隣に置く。印を書き終えてからログイン情報を写す。
export async function markOwner(path: string): Promise<string> {
  const key = (await identity(path))?.key;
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
    if (key ? (await identity(path))?.key !== key : !(await lstat(path)).isDirectory()) return;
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

async function statIfPresent(path: string) {
  try {
    return await lstat(path, { bigint: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function checkOwner(marker: string, finished: boolean, now: number) {
  const info = await statIfPresent(marker);
  if (!info) return finished ? { hasOwner: false, expired: true } : null;
  if (!info.isFile() || info.nlink !== 1n || !info.size || info.size > 128n) return null;
  const owner = parseOwner(await readFile(marker, 'utf8'));
  if (!owner) return null;
  const expired = stale(info.mtimeNs, now) && now - owner.startedAt >= STALE_HOME_MS;
  if (!finished && !expired) return null;
  if ((await ownerStatus(owner)) !== 'missing') return null;
  return { hasOwner: true, expired };
}

async function checkMarkers(key: string, finished: boolean, now: number) {
  // 両方が残っていれば終了印の側でだけ扱い、所有者の不在も必要とする。
  const done = await statIfPresent(key + '.done');
  if (finished !== Boolean(done)) return null;
  if (done && (!done.isFile() || done.nlink !== 1n || done.size !== 0n)) return null;
  const owner = await checkOwner(key + '.owner', finished, now);
  if (!owner) return null;
  return { hasOwner: owner.hasOwner, expired: owner.expired && (!done || stale(done.mtimeNs, now)) };
}

async function sweepTarget(path: string, marker: string, now: number) {
  const finished = marker.endsWith('.done');
  const home = await identity(path);
  if (!home || marker !== home.key + (finished ? '.done' : '.owner')) return null;
  const old = stale(home.mtimeNs, now);
  if (!finished && !old) return null;
  const markers = await checkMarkers(home.key, finished, now);
  if (!markers) return null;
  const expired = old && markers.expired;
  // まだ認証コピーだけが対象なら、消し終えたホームでは排他も取らない。
  if (!expired && !(await statIfPresent(join(path, AUTH_FILE)))?.isFile()) return null;
  return { key: home.key, expired, finished, hasOwner: markers.hasOwner };
}

async function sweepOne(path: string, marker: string, now: number): Promise<void> {
  const target = await sweepTarget(path, marker, now);
  if (!target) return;
  // .done と .owner は旧版と同じ排他を共有し、取得後に印と実体を再確認する。
  const lock = target.key + '.done.lock';
  await writeFile(lock, '', EXCLUSIVE);
  try {
    const current = await sweepTarget(path, marker, now);
    if (!current || current.key !== target.key) return;
    // 所有者の照会中に実体や更新時刻が変わったら次回に回す。
    const home = await identity(path);
    if (home?.key !== current.key || (current.expired && !stale(home.mtimeNs, now))) return;
    await removeAuth(path);
    if (!current.expired) return;
    await rm(path, { recursive: true, force: true });
    if (current.hasOwner) await rm(current.key + '.owner');
    if (current.finished) await rm(marker);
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
