import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as cleanup from './home-cleanup.ts';
import { currentOwner, ownerStatus } from './home-owner.ts';
import { withIsolatedCodexHome } from './home.ts';

const temp = vi.hoisted(() => ({ path: '' }));
vi.mock('node:os', async (original) => {
  const os = await original<typeof import('node:os')>();
  return { ...os, tmpdir: () => temp.path || os.tmpdir() };
});

const day = 86_400_000;
const { markOwner, sweepStaleIsolatedHomes } = cleanup;
const pid = process.pid === 42 ? 43 : 42;

function probeError(code: string) {
  return vi.spyOn(process, 'kill').mockImplementation(() => {
    throw Object.assign(new Error(code), { code });
  });
}

// finally を通らなかった状態。実際に作った印の PID を試験専用のものに替える。
async function interrupted() {
  const path = await mkdtemp(join(temp.path, 'agent-guild-codex-'));
  const key = await markOwner(path);
  const marker = key + '.owner';
  const auth = join(path, 'auth.json');
  await writeFile(marker, JSON.stringify({ ...currentOwner, pid }));
  await writeFile(auth, 'dummy');
  const now = Math.ceil(Date.now() / 1000) * 1000;
  await utimes(marker, now / 1000, now / 1000);
  await utimes(path, now / 1000, now / 1000);
  return { path, marker, auth, due: now + day, lock: key + '.done.lock' };
}

describe('一時ホームの所有印', () => {
  beforeEach(async () => {
    temp.path = await mkdtemp(join(tmpdir(), 'guild-home-owner-'));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    await rm(temp.path, { force: true, recursive: true });
    temp.path = '';
  });

  it('起動時に実行依頼を待たず、所有者がいない24時間経過済みのホームを回収する', async () => {
    const { due } = await interrupted();
    const probe = probeError('ESRCH');
    vi.useFakeTimers({ toFake: ['setInterval', 'Date'] });
    vi.setSystemTime(due + 1);
    vi.resetModules();
    const fresh = await import('./home-cleanup.ts');
    fresh.startHomeSweeps();
    await vi.waitFor(async () => expect(await readdir(temp.path)).toEqual([]));
    expect(probe).toHaveBeenCalledWith(pid, 0);
  });

  it('24時間の直前は残し、境界以降は排他を取って消す', async () => {
    const { auth, due, lock } = await interrupted();
    const probe = probeError('ESRCH');
    await sweepStaleIsolatedHomes(temp.path, due - 1);
    expect(existsSync(auth)).toBe(true);
    expect(probe).not.toHaveBeenCalled();
    await writeFile(lock, '');
    await sweepStaleIsolatedHomes(temp.path, due);
    expect(existsSync(auth)).toBe(true);
    await rm(lock);
    await sweepStaleIsolatedHomes(temp.path, due);
    expect(await readdir(temp.path)).toEqual([]);
  });

  it('認証を写すときは所有印を作れなければ実行せず、空のホームを片付ける', async () => {
    const auth = join(temp.path, 'auth.json');
    await writeFile(auth, 'fixture');
    vi.spyOn(cleanup, 'markOwner').mockRejectedValueOnce(new Error('owner unavailable'));
    const action = vi.fn(() => Promise.resolve());
    await expect(withIsolatedCodexHome({ CODEX_HOME: temp.path }, action)).rejects.toThrow('owner unavailable');
    expect(action).not.toHaveBeenCalled();
    expect(await readdir(temp.path)).toEqual(['auth.json']);
    expect(await readFile(auth, 'utf8')).toBe('fixture');
  });

  it.each([
    { mode: 'API キー', key: 'dummy', desktopAuth: true, source: true },
    { mode: '引き継ぎ無効', key: '', desktopAuth: false, source: true },
    { mode: '元のファイルなし', key: '', desktopAuth: true, source: false },
  ])('$mode では印が作れなくても続行し、作ったホームだけを終了時に消す', async ({ key, desktopAuth, source }) => {
    if (source) await writeFile(join(temp.path, 'auth.json'), 'fixture');
    const mark = vi.spyOn(cleanup, 'markOwner').mockRejectedValueOnce(new Error('owner unavailable'));
    const other = await mkdtemp(join(temp.path, 'agent-guild-codex-'));
    const path = await withIsolatedCodexHome(
      { CODEX_HOME: temp.path, OPENAI_API_KEY: key },
      async ({ CODEX_HOME }) => {
        expect(await readdir(CODEX_HOME)).toEqual([]);
        await writeFile(join(CODEX_HOME, 'run.log'), 'test');
        await sweepStaleIsolatedHomes(temp.path, Date.now() + 2 * day);
        expect(await readFile(join(CODEX_HOME, 'run.log'), 'utf8')).toBe('test');
        return CODEX_HOME;
      },
      { desktopAuth },
    );
    expect(mark).toHaveBeenCalledWith(path);
    expect(existsSync(path)).toBe(false);
    expect(existsSync(other)).toBe(true);
    if (source) expect(await readFile(join(temp.path, 'auth.json'), 'utf8')).toBe('fixture');
    expect((await readdir(temp.path)).filter((n) => /\.(owner|done)$/.test(n))).toEqual([]);
  });

  it('印なしで実行が失敗しても自分のホームを消し、元の失敗を返す', async () => {
    vi.spyOn(cleanup, 'markOwner').mockRejectedValueOnce(new Error('owner unavailable'));
    const failure = new Error('run failed');
    await expect(withIsolatedCodexHome({ OPENAI_API_KEY: 'dummy' }, () => Promise.reject(failure))).rejects.toBe(
      failure,
    );
    expect(await readdir(temp.path)).toEqual([]);
  });

  it('所有者がいなくてもフォルダの更新から24時間未満なら端数を切り捨てない', async () => {
    const { auth, path, due } = await interrupted();
    probeError('ESRCH');
    await utimes(path, due / 1000, due / 1000 + 0.0005);
    const ns = (await stat(path, { bigint: true })).mtimeNs;
    const first = Number((ns + 999_999n) / 1_000_000n) + day;
    await sweepStaleIsolatedHomes(temp.path, first - 1);
    expect(existsSync(auth)).toBe(true);
    await sweepStaleIsolatedHomes(temp.path, first);
    expect(await readdir(temp.path)).toEqual([]);
  });

  it('実行中は印に PID と開始時刻があり、実行が終了すれば消える', async () => {
    await withIsolatedCodexHome({ OPENAI_API_KEY: 'dummy' }, async ({ CODEX_HOME }) => {
      const marker = (await readdir(temp.path)).find((n) => n.endsWith('.owner'));
      expect(await readFile(join(temp.path, String(marker)), 'utf8')).toBe(JSON.stringify(currentOwner));
      expect(currentOwner.pid).toBe(process.pid);
      expect(await ownerStatus(currentOwner)).toBe('running');
      await sweepStaleIsolatedHomes(temp.path, Date.now() + 2 * day);
      expect(existsSync(CODEX_HOME)).toBe(true);
    });
    expect(await readdir(temp.path)).toEqual([]);
  });

  it('同じ PID でも開始時刻が異なるなら再利用と判定して残す', async () => {
    const { marker, auth, due } = await interrupted();
    const old = { ...currentOwner, startedAt: currentOwner.startedAt - day };
    await writeFile(marker, JSON.stringify(old));
    expect(await ownerStatus(old)).toBe('reused');
    await sweepStaleIsolatedHomes(temp.path, due + day);
    expect(existsSync(auth)).toBe(true);
  });

  it('プロセス照会が拒否されたら残し、後から不在を確認できれば再試行する', async () => {
    const { auth, due } = await interrupted();
    const probe = probeError('EPERM');
    await sweepStaleIsolatedHomes(temp.path, due);
    expect(existsSync(auth)).toBe(true);
    probe.mockRestore();
    probeError('ESRCH');
    await sweepStaleIsolatedHomes(temp.path, due + day);
    expect(await readdir(temp.path)).toEqual([]);
  });

  it('排他を取った後に不在を再確認できなければ消さない', async () => {
    const { auth, due, lock } = await interrupted();
    const probe = probeError('EPERM').mockImplementationOnce(() => {
      throw Object.assign(new Error('missing'), { code: 'ESRCH' });
    });
    await sweepStaleIsolatedHomes(temp.path, due);
    expect(probe).toHaveBeenCalledTimes(2);
    expect(existsSync(lock)).toBe(false);
    expect(existsSync(auth)).toBe(true);
  });

  it('ホームが古くても印が新しい間は残す', async () => {
    const { auth, due, marker } = await interrupted();
    const probe = probeError('ESRCH');
    await utimes(marker, due / 1000, due / 1000);
    await sweepStaleIsolatedHomes(temp.path, due + day - 1);
    expect(probe).not.toHaveBeenCalled();
    expect(existsSync(auth)).toBe(true);
    await sweepStaleIsolatedHomes(temp.path, due + day);
    expect(await readdir(temp.path)).toEqual([]);
  });

  it('印なし・不正な印・ホームと印の組み違いは残す', async () => {
    const { marker, auth, due } = await interrupted();
    const probe = probeError('ESRCH');
    await rm(marker);
    await sweepStaleIsolatedHomes(temp.path, due + day);
    expect(existsSync(auth)).toBe(true);
    for (const text of ['{', '{}', '{"pid":-1,"startedAt":1}', '{"pid":42}', '{"pid":42,"startedAt":0}']) {
      await writeFile(marker, text);
      await sweepStaleIsolatedHomes(temp.path, due + day);
      expect(existsSync(auth)).toBe(true);
    }
    await writeFile(marker.replace(/\.\d+\.owner$/, '.0.owner'), JSON.stringify({ ...currentOwner, pid }));
    await sweepStaleIsolatedHomes(temp.path, due + day);
    expect(existsSync(auth)).toBe(true);
    expect(probe).not.toHaveBeenCalled();
  });
});
