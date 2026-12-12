// 通常の Codex 実行に、利用者の config.toml・Apps・plugins・MCP サーバーを持ち込まないための専用 CODEX_HOME。
// デスクトップ認証ではログインだけを保つため auth.json だけを写し、API キー認証ではファイルを何も写さない。
// 実行中に Codex がトークンを更新したら、終わったときに元の auth.json へ書き戻す（ほかの更新があれば上書きしない）。

import { randomUUID } from 'node:crypto';
import { mkdtemp, open, readFile, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { logError } from '../../log.ts';
import { AUTH_FILE, markOwner, removeIsolatedHome, startHomeSweeps } from './home-cleanup.ts';
export { sweepStaleIsolatedHomes } from './home-cleanup.ts';

/** 書き戻しの間だけ元のホームに置くロックファイル（同じアプリのほかの実行どうしの排他） */
const LOCK_FILE = 'auth.json.agent-guild.lock';
const LOCK_ATTEMPTS = 40;
const LOCK_INTERVAL_MS = 50;
/** これより古いロックは、落ちた実行の残りとみなして消す */
const STALE_LOCK_MS = 30_000;
/** 実行ごとの一時ホームの名前の頭（tmpdir の下に mkdtemp で作る） */
const ISOLATED_HOME_PREFIX = 'agent-guild-codex-';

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

async function registerHome(path: string, needsCopy: boolean): Promise<string | undefined> {
  try {
    return await markOwner(path);
  } catch (error) {
    if (needsCopy) {
      // 認証を写す前に中止する。作りかけの空ディレクトリだけ片付ける。
      await rmdir(path).catch(() => undefined);
      throw error;
    }
    logError('警告: 所有印を作れないため Codex の一時ホームを残します: ' + path, error);
    return undefined;
  }
}

/** action の間だけ、利用者の設定から隔離した CODEX_HOME を使う。管理できるホームは実行後に片付ける。 */
export async function withIsolatedCodexHome<T>(
  env: Readonly<Record<string, string>>,
  action: (isolatedEnv: IsolatedCodexEnvironment) => Promise<T>,
  options: { root?: string; desktopAuth?: boolean } = {},
): Promise<T> {
  const sourceHome = configuredCodexHome(env);
  // The dispatcher removes the managed state directory before each run.
  if (!options.root) startHomeSweeps();
  const desktop = options.desktopAuth !== false && !env.OPENAI_API_KEY?.trim();
  const auth = desktop ? await readIfExists(join(sourceHome, AUTH_FILE)) : null;
  const isolatedHome = await mkdtemp(join(options.root ?? tmpdir(), ISOLATED_HOME_PREFIX));
  const ownerKey = options.root ? undefined : await registerHome(isolatedHome, auth !== null);
  let copied: Buffer | null = null;
  try {
    if (auth !== null) {
      await writeFile(join(isolatedHome, AUTH_FILE), auth, { mode: 0o600 });
      copied = auth;
    }
    return await action({ ...env, CODEX_HOME: isolatedHome });
  } finally {
    // 失敗した実行でもトークンは更新されていることがあるので、結果にかかわらず書き戻しを試す。
    if (copied !== null) {
      await writeBackRefreshedAuth(sourceHome, isolatedHome, copied).catch((error: unknown) =>
        logError('Codex のログイン情報を書き戻せませんでした', error),
      );
    }
    // 管理下の root 以外で所有印を作れなかったホームには終了印も付けない。
    if (options.root || ownerKey) await removeIsolatedHome(isolatedHome, ownerKey);
  }
}
