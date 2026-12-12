// 実行ごとの一時 CODEX_HOME の片付けが失敗しても、実行の結果を失敗にしないことのテスト。
// Windows で Codex の sqlite（goals_1.sqlite）が閉じきらず、rm が EBUSY を返した不具合の再現。
// node:fs/promises の rm だけを差し替え、一時ホーム（agent-guild-codex-）の再帰削除で EBUSY を返す。

import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fsState = vi.hoisted(() => ({
  root: '',
  busy: false,
  authBusy: false,
  order: [] as string[],
  calls: [] as { path: string; options: unknown }[],
}));

vi.mock('node:os', async (original) => {
  const os = await original<typeof import('node:os')>();
  return { ...os, tmpdir: () => fsState.root || os.tmpdir() };
});

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const rm: typeof actual.rm = async (path, options) => {
    const target = String(path);
    if (basename(target) === 'auth.json') {
      fsState.order.push(target);
      if (fsState.authBusy) throw Object.assign(new Error('auth busy'), { code: 'EBUSY' });
    }
    if (basename(target).startsWith('agent-guild-codex-') && options?.recursive) {
      fsState.order.push(target);
      fsState.calls.push({ path: target, options });
      if (fsState.busy) {
        throw Object.assign(new Error(`EBUSY: resource busy or locked, unlink '${join(target, 'goals_1.sqlite')}'`), {
          code: 'EBUSY',
        });
      }
    }
    return actual.rm(path, options);
  };
  return { ...actual, rm };
});

const { sweepStaleIsolatedHomes, withIsolatedCodexHome } = await import('./home.ts');
const { rm } = await import('node:fs/promises');

describe('isolated Codex home cleanup', () => {
  let root = '';
  /** 実行中に stderr へ書かれた文字列（ログの警告を確かめる） */
  let stderrText = '';

  beforeEach(async () => {
    fsState.busy = false;
    fsState.authBusy = false;
    fsState.order.length = 0;
    fsState.calls.length = 0;
    stderrText = '';
    root = await mkdtemp(join(tmpdir(), 'agent-guild-home-cleanup-test-'));
    fsState.root = root;
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
      stderrText += String(chunk);
      return true;
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    fsState.root = '';
    fsState.busy = false;
    // 消すときの rm も calls に積まれるので、先に写してから回す
    const leftovers = fsState.calls.map((call) => call.path);
    for (const path of leftovers) await rm(path, { recursive: true, force: true });
    await rm(root, { recursive: true, force: true });
  });

  it('一時ホームが EBUSY で消せなくても、実行は成功として結果を返し、警告を出す', async () => {
    fsState.busy = true;
    let isolatedHome = '';
    await expect(
      withIsolatedCodexHome(
        { CODEX_HOME: join(root, 'ambient'), OPENAI_API_KEY: 'api-key' },
        async ({ CODEX_HOME }) => {
          isolatedHome = CODEX_HOME;
          await writeFile(join(CODEX_HOME, 'goals_1.sqlite'), 'locked');
          return 'final answer';
        },
      ),
    ).resolves.toBe('final answer');
    const call = fsState.calls.find((entry) => entry.path === isolatedHome);
    expect(call?.options).toMatchObject({ recursive: true, force: true });
    expect((call?.options as { maxRetries?: number } | undefined)?.maxRetries).toBeGreaterThan(0);
    expect(stderrText).toContain('Codex の一時ホームを消せませんでした');
    expect(stderrText).toContain('EBUSY');
  });

  it('実行が失敗したときは、片付けの EBUSY ではなく実行の失敗をそのまま返す', async () => {
    fsState.busy = true;
    await expect(
      withIsolatedCodexHome({ CODEX_HOME: join(root, 'ambient'), OPENAI_API_KEY: 'api-key' }, () =>
        Promise.reject(new Error('run failed')),
      ),
    ).rejects.toThrow('run failed');
  });

  it('消せたときは警告を出さない', async () => {
    let isolatedHome = '';
    await withIsolatedCodexHome({ CODEX_HOME: join(root, 'ambient'), OPENAI_API_KEY: 'api-key' }, async (env) => {
      isolatedHome = env.CODEX_HOME;
      await writeFile(join(isolatedHome, 'goals_1.sqlite'), 'db');
    });
    expect(existsSync(isolatedHome)).toBe(false);
    expect(stderrText).not.toContain('Codex の一時ホームを消せませんでした');
  });

  const day = 24 * 60 * 60_000;
  const env = { OPENAI_API_KEY: 'dummy' };

  it('書き戻し後、再帰削除より先に一時 auth.json を消す。EBUSY でも元の更新は残る', async () => {
    const ambient = join(root, 'ambient');
    const auth = join(ambient, 'auth.json');
    const data = (id: string) => JSON.stringify({ tokens: { account_id: 'dummy', refresh_token: id } });
    await mkdir(ambient);
    await writeFile(auth, data('before'));
    fsState.busy = true;
    const path = await withIsolatedCodexHome({ CODEX_HOME: ambient }, async ({ CODEX_HOME }) => {
      await writeFile(join(CODEX_HOME, 'auth.json'), data('after'));
      return CODEX_HOME;
    });
    expect(fsState.order).toEqual([join(path, 'auth.json'), path]);
    expect(existsSync(path)).toBe(true);
    expect(existsSync(join(path, 'auth.json'))).toBe(false);
    expect(await readFile(auth, 'utf8')).toBe(data('after'));
    expect((await readdir(root)).filter((name) => name.endsWith('.owner'))).toEqual([]);
  });

  it('auth.json 単体の削除に失敗しても再帰削除を試し、実行結果を返す', async () => {
    fsState.authBusy = true;
    const path = await withIsolatedCodexHome(env, async ({ CODEX_HOME }) => {
      await writeFile(join(CODEX_HOME, 'auth.json'), 'dummy');
      return CODEX_HOME;
    });
    expect(fsState.order).toEqual([join(path, 'auth.json'), path]);
    expect(await readdir(root)).toEqual([]);
  });

  async function leftover() {
    fsState.busy = true;
    const home = await withIsolatedCodexHome(env, (e) => Promise.resolve(e.CODEX_HOME));
    fsState.busy = false;
    const ticket = (await readdir(root)).find(
      (name) => name.startsWith(basename(home) + '.') && name.endsWith('.done'),
    );
    expect(ticket).toBeDefined();
    const time = new Date('2025-01-01T00:00:00Z');
    for (const path of [home, join(root, String(ticket))]) await utimes(path, time, time);
    return { home, ticket: join(root, String(ticket)), now: time.getTime() + day };
  }

  it('24時間ちょうどから対象にし、並行する掃除は一方だけが消す', async () => {
    const { home, now } = await leftover();
    await sweepStaleIsolatedHomes(root, now - 1);
    expect(existsSync(home)).toBe(true);
    await Promise.all([sweepStaleIsolatedHomes(root, now), sweepStaleIsolatedHomes(root, now)]);
    expect(await readdir(root)).toEqual([]);
    expect(fsState.calls.filter((c) => c.path === home)).toHaveLength(2);
  });

  it('別プロセスが点検中ならスキップし、排他解除後に再試行する', async () => {
    const { home, ticket, now } = await leftover();
    await writeFile(ticket + '.lock', '');
    await sweepStaleIsolatedHomes(root, now);
    expect(existsSync(home)).toBe(true);
    await rm(ticket + '.lock');
    await sweepStaleIsolatedHomes(root, now + 30 * 60_000);
    expect(await readdir(root)).toEqual([]);
  });

  it('古くても実行中、所有不明、印の合わないものは残す', async () => {
    const old = new Date(0);
    const unknown = join(root, 'agent-guild-codex-ABCxyz');
    await mkdir(unknown);
    await writeFile(unknown + '.123.456.done', '');
    await withIsolatedCodexHome(env, async ({ CODEX_HOME }) => {
      for (const path of [CODEX_HOME, unknown]) await utimes(path, old, old);
      await sweepStaleIsolatedHomes(root, Date.now() + 2 * day);
      expect([CODEX_HOME, unknown].every((path) => existsSync(path))).toBe(true);
    });
  });

  it('30分ごとのタイマーは一つで終了を妨げず、ロック解除後の周期に消す', async () => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    const intervals = vi.spyOn(globalThis, 'setInterval');
    const fresh = await import('./home.ts');
    await fresh.withIsolatedCodexHome(env, () => Promise.resolve());
    await fresh.withIsolatedCodexHome(env, () => Promise.resolve());
    expect(intervals).toHaveBeenCalledTimes(1);
    expect(intervals.mock.calls[0]?.[1]).toBe(30 * 60_000);
    expect((intervals.mock.results[0]?.value as NodeJS.Timeout).hasRef()).toBe(false);
    const { home, now } = await leftover();
    vi.setSystemTime(now - 30 * 60_000);
    fsState.busy = true;
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    await vi.waitFor(async () => {
      expect(fsState.calls.filter((c) => c.path === home)).toHaveLength(2);
      expect(await readdir(root)).toHaveLength(2);
    });
    expect(existsSync(home)).toBe(true);
    fsState.busy = false;
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    await vi.waitFor(async () => expect(await readdir(root)).toEqual([]));
  });
});
