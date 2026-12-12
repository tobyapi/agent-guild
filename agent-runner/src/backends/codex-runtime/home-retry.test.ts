import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cleanup from './home-cleanup.ts';
import { withIsolatedCodexHome } from './home.ts';

const temp = vi.hoisted(() => ({ path: '' }));
vi.mock('node:os', async (original) => {
  const os = await original<typeof import('node:os')>();
  return { ...os, tmpdir: () => temp.path || os.tmpdir() };
});

const busy = vi.hoisted(() => new Set<string>());
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  const remove: typeof fs.rm = async (path, options) => {
    if (busy.has(String(path))) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
    await fs.rm(path, options);
  };
  return { ...fs, rm: remove };
});

const { markOwner, removeIsolatedHome, sweepStaleIsolatedHomes } = cleanup;
const tick = 30 * 60_000;
const day = 48 * tick;

describe('終了した一時ホームの認証コピーの再削除', () => {
  let root: string;
  let home: string;
  let auth: string;
  let key: string;
  let done: string;
  let now: number;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'guild-home-retry-'));
    home = await mkdtemp(join(root, 'agent-guild-codex-'));
    key = await markOwner(home);
    done = key + '.done';
    auth = join(home, 'auth.json');
    await writeFile(auth, 'copy');
    await writeFile(join(home, 'other'), 'keep');
    now = Date.now();
  });

  afterEach(async () => {
    temp.path = '';
    busy.clear();
    vi.restoreAllMocks();
    await rm(root, { recursive: true, force: true });
  });

  it('所有印なしの終了時に EBUSY なら結果を返し、印を足さず次の点検でも残す', async () => {
    temp.path = await mkdtemp(join(root, 'unmarked-'));
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    vi.spyOn(cleanup, 'markOwner').mockRejectedValueOnce(new Error('owner unavailable'));
    const path = await withIsolatedCodexHome({ OPENAI_API_KEY: 'dummy' }, async ({ CODEX_HOME }) => {
      await writeFile(join(CODEX_HOME, 'goals_1.sqlite'), 'locked');
      busy.add(CODEX_HOME);
      return CODEX_HOME;
    });
    expect(stderr).toHaveBeenCalledWith(expect.stringContaining('一時ホームを消せませんでした: ' + path));
    expect(await readdir(temp.path)).toEqual([basename(path)]);
    busy.clear();
    await sweepStaleIsolatedHomes(temp.path, now + 2 * day);
    expect(await readFile(join(path, 'goals_1.sqlite'), 'utf8')).toBe('locked');
  });

  it('ロック中は次の点検に持ち越し、解除後は24時間を待たず認証だけを消す', async () => {
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    busy.add(home);
    busy.add(auth);
    await removeIsolatedHome(home, key);
    expect(existsSync(done)).toBe(true);
    expect(existsSync(key + '.owner')).toBe(false);
    busy.delete(home);
    await sweepStaleIsolatedHomes(root, now + tick);
    expect(await readFile(auth, 'utf8')).toBe('copy');
    expect(existsSync(done + '.lock')).toBe(false);
    busy.delete(auth);
    await sweepStaleIsolatedHomes(root, now + 2 * tick);
    expect(existsSync(auth)).toBe(false);
    expect(await readFile(join(home, 'other'), 'utf8')).toBe('keep');
    expect(existsSync(done)).toBe(true);
    await sweepStaleIsolatedHomes(root, now + day - 1);
    expect(existsSync(home)).toBe(true);
    await sweepStaleIsolatedHomes(root, now + day + tick);
    expect(existsSync(home)).toBe(false);
    expect(existsSync(done)).toBe(false);
  });

  it('終了印なし、壊れた終了印、実体違い、点検中は消さない', async () => {
    await rm(key + '.owner');
    await writeFile(home + '.1.2.done', '');
    await sweepStaleIsolatedHomes(root, now + tick);
    expect(existsSync(auth)).toBe(true);
    await writeFile(done, 'invalid');
    await sweepStaleIsolatedHomes(root, now + tick);
    expect(existsSync(auth)).toBe(true);
    await writeFile(done, '');
    await writeFile(done + '.lock', '');
    await sweepStaleIsolatedHomes(root, now + tick);
    expect(existsSync(auth)).toBe(true);
    await rm(done + '.lock');
    await sweepStaleIsolatedHomes(root, now + tick);
    expect(existsSync(auth)).toBe(false);
    expect(existsSync(home)).toBe(true);
  });

  it('所有者が稼働中なら終了印が併存しても消さない', async () => {
    await sweepStaleIsolatedHomes(root, now + tick);
    expect(existsSync(auth)).toBe(true);
    await writeFile(done, '');
    await sweepStaleIsolatedHomes(root, now + tick);
    await sweepStaleIsolatedHomes(root, now + 2 * day);
    expect(await readFile(auth, 'utf8')).toBe('copy');
  });

  it('両方の印があれば不在を確認できてから認証だけを消し、期限後に両方の印も片付ける', async () => {
    await writeFile(done, '');
    const pid = process.pid === 42 ? 43 : 42;
    await writeFile(key + '.owner', JSON.stringify({ pid, startedAt: now }));
    const probe = vi.spyOn(process, 'kill').mockImplementation(() => {
      throw Object.assign(new Error('missing'), { code: 'ESRCH' });
    });
    probe.mockImplementationOnce(() => {
      throw Object.assign(new Error('unknown'), { code: 'EPERM' });
    });
    await sweepStaleIsolatedHomes(root, now + tick);
    expect(existsSync(auth)).toBe(true);
    await sweepStaleIsolatedHomes(root, now + 2 * tick);
    expect(existsSync(auth)).toBe(false);
    expect(existsSync(home)).toBe(true);
    await sweepStaleIsolatedHomes(root, now + 2 * day);
    expect([home, done, key + '.owner'].some(existsSync)).toBe(false);
  });
});
