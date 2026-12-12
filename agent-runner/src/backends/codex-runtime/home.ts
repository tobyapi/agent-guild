// 通常の Codex 実行に、利用者の config.toml・Apps・plugins・MCP サーバーを持ち込まないための専用 CODEX_HOME。
// デスクトップ認証ではログインだけを保つため auth.json だけを写し、API キー認証ではファイルを何も写さない。
// 実行中に Codex がトークンを更新したら、終わったときに元の auth.json へ書き戻す（ほかの更新があれば上書きしない）。

import { randomUUID } from 'node:crypto';
import { lstat, mkdtemp, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { logError } from '../../log.ts';

const AUTH_FILE = 'auth.json';
/** 書き戻しの間だけ元のホームに置くロックファイル（同じアプリのほかの実行どうしの排他） */
const LOCK_FILE = 'auth.json.agent-guild.lock';
const LOCK_ATTEMPTS = 40;
const LOCK_INTERVAL_MS = 50;
/** これより古いロックは、落ちた実行の残りとみなして消す */
const STALE_LOCK_MS = 30_000;
/** 実行ごとの一時ホームの名前の頭（tmpdir の下に mkdtemp で作る） */
const ISOLATED_HOME_PREFIX = 'agent-guild-codex-';
/** 一時ホームを消すときの再試行（Node の rm は EBUSY・EPERM などで retryDelay × 回数ずつ待つ。合計およそ 1.5 秒） */
const CLEANUP_RETRIES = 5;
const CLEANUP_RETRY_DELAY_MS = 100;
/** これより古い一時ホームは、消せずに残った前の実行の残りとみなして消す */
const STALE_HOME_MS = 24 * 60 * 60 * 1000;

export type IsolatedCodexEnvironment = Record<string, string> & { CODEX_HOME: string };

function configuredCodexHome(env: Readonly<Record<string, string>>): string {
  return env.CODEX_HOME || join(homedir(), '.codex');
}

async function readIfExists(path: string): Promise<Buffer | null> {
  try {
    return await readFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

/** 写した内容を返す（元が無ければ null）。書き戻すときの比較の基準にする。 */
async function copyDesktopAuth(sourceHome: string, isolatedHome: string): Promise<Buffer | null> {
  const auth = await readIfExists(join(sourceHome, AUTH_FILE));
  if (auth !== null) await writeFile(join(isolatedHome, AUTH_FILE), auth, { mode: 0o600 });
  return auth;
}

async function acquireLock(sourceHome: string): Promise<(() => Promise<void>) | null> {
  const lock = join(sourceHome, LOCK_FILE);
  for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt += 1) {
    try {
      const handle = await open(lock, 'wx');
      await handle.close();
      return () => rm(lock, { force: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const age = await stat(lock).then(
        (info) => Date.now() - info.mtimeMs,
        () => 0,
      );
      if (age > STALE_LOCK_MS) await rm(lock, { force: true });
      else await new Promise((resolve) => setTimeout(resolve, LOCK_INTERVAL_MS));
    }
  }
  return null;
}

/** auth.json の tokens.account_id と、tokens.refresh_token があるか。JSON として読めなければ null。 */
function readAuthShape(content: Buffer): { accountId: unknown; hasRefreshToken: boolean } | null {
  try {
    const parsed: unknown = JSON.parse(content.toString('utf8'));
    const tokens = (parsed as { tokens?: unknown } | null)?.tokens;
    if (typeof tokens !== 'object' || tokens === null) return { accountId: undefined, hasRefreshToken: false };
    const { account_id: accountId, refresh_token: refreshToken } = tokens as Record<string, unknown>;
    return { accountId, hasRefreshToken: typeof refreshToken === 'string' && refreshToken !== '' };
  } catch {
    return null;
  }
}

/**
 * 書き戻してよい中身か。JSON として読めて、refresh_token があり、account_id が写したときと同じときだけ認める。
 * Codex を止めた瞬間の書きかけや、別アカウントの中身を本物へ写さないため。中身そのものはログに出さない。
 */
function refusalReason(refreshed: Buffer, copied: Buffer): string | null {
  const after = readAuthShape(refreshed);
  if (after === null) return 'JSON として読めない';
  if (!after.hasRefreshToken) return 'refresh_token がない';
  const before = readAuthShape(copied);
  if (typeof after.accountId !== 'string' || after.accountId === '' || before?.accountId !== after.accountId) {
    return 'account_id が写したときと違う';
  }
  return null;
}

/** コピー後に元が変わっていない場合だけ、更新された auth.json を同じフォルダからの rename で戻す。 */
async function writeBackRefreshedAuth(sourceHome: string, isolatedHome: string, copied: Buffer): Promise<void> {
  const refreshed = await readIfExists(join(isolatedHome, AUTH_FILE));
  if (refreshed === null || refreshed.equals(copied)) return;
  const refusal = refusalReason(refreshed, copied);
  if (refusal !== null) {
    logError(`Codex のログイン情報を書き戻しませんでした（${refusal}）`);
    return;
  }
  const release = await acquireLock(sourceHome);
  if (release === null) {
    logError('Codex のログイン情報を書き戻せませんでした（ロックを取れない）');
    return;
  }
  try {
    const target = join(sourceHome, AUTH_FILE);
    const current = await readIfExists(target);
    if (current === null || !current.equals(copied)) return;
    const temporary = join(sourceHome, `${AUTH_FILE}.${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, refreshed, { mode: 0o600, flag: 'wx' });
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
  } finally {
    await release();
  }
}

/** action の間だけ、利用者の設定から隔離した CODEX_HOME を使う。終わり方にかかわらず残りを消す。 */
export async function withIsolatedCodexHome<T>(
  env: Readonly<Record<string, string>>,
  action: (isolatedEnv: IsolatedCodexEnvironment) => Promise<T>,
  options: { root?: string; desktopAuth?: boolean } = {},
): Promise<T> {
  const sourceHome = configuredCodexHome(env);
  // The dispatcher removes the managed state directory before each run.
  if (!options.root) startSweeps();
  const isolatedHome = await mkdtemp(join(options.root ?? tmpdir(), ISOLATED_HOME_PREFIX));
  let copied: Buffer | null = null;
  try {
    // API キー方式はファイルの認証を使わない。デスクトップ方式だけ既存のログインを引き継ぐ。
    if (options.desktopAuth !== false && !env.OPENAI_API_KEY?.trim())
      copied = await copyDesktopAuth(sourceHome, isolatedHome);
    return await action({ ...env, CODEX_HOME: isolatedHome });
  } finally {
    // 失敗した実行でもトークンは更新されていることがあるので、結果にかかわらず書き戻しを試す。
    if (copied !== null) {
      await writeBackRefreshedAuth(sourceHome, isolatedHome, copied).catch((error: unknown) =>
        logError('Codex のログイン情報を書き戻せませんでした', error),
      );
    }
    await removeIsolatedHome(isolatedHome, !options.root);
  }
}

// 終了時に削除できなかったホームだけを再試行する。名前の再利用に備え、実体の識別子を含める。
async function ticketFor(path: string, now = Infinity): Promise<string | null> {
  const info = await lstat(path, { bigint: true });
  if (!info.isDirectory() || !info.ino || !(now - Number(info.mtimeMs) >= STALE_HOME_MS)) return null;
  return `${path}.${info.ino}.${info.birthtimeNs}.done`;
}

async function markFinished(path: string): Promise<void> {
  const ticket = await ticketFor(path);
  if (ticket) await writeFile(ticket, '', { flag: 'wx', mode: 0o600 });
}

// Windows の sqlite などが閉じきらなくても実行結果は維持する。管理下の root は次回初期化に任せる。
async function removeIsolatedHome(path: string, unmanaged: boolean): Promise<void> {
  try {
    await rm(path, { recursive: true, force: true, maxRetries: CLEANUP_RETRIES, retryDelay: CLEANUP_RETRY_DELAY_MS });
  } catch (error) {
    if (unmanaged) await markFinished(path).catch(() => undefined);
    logError(`警告: Codex の一時ホームを消せませんでした: ${path}`, error);
  }
}

export async function sweepStaleIsolatedHomes(root: string = tmpdir(), now: number = Date.now()): Promise<void> {
  for (const name of await readdir(root).catch(() => [] as string[])) {
    const match = /^(agent-guild-codex-[a-zA-Z0-9]{6})\.\d+\.\d+\.done$/.exec(name);
    if (!match?.[1]) continue;
    const path = join(root, match[1]);
    try {
      const ticket = await ticketFor(path, now);
      if (ticket !== join(root, name)) continue;
      // 複数プロセスからの点検を排他する。取得できなければ何もしない。
      const lock = ticket + '.lock';
      await writeFile(lock, '', { flag: 'wx', mode: 0o600 });
      try {
        const marker = await lstat(ticket);
        if (!marker.isFile() || marker.size !== 0 || now - marker.mtimeMs < STALE_HOME_MS) continue;
        if ((await ticketFor(path, now)) !== ticket) continue;
        await rm(path, { recursive: true, force: true });
        await rm(ticket);
      } finally {
        await rm(lock, { force: true });
      }
    } catch {
      // 読み取り不能、他の掃除との競合などはスキップする。
    }
  }
}

let timer: NodeJS.Timeout | undefined;
function startSweeps(): void {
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
