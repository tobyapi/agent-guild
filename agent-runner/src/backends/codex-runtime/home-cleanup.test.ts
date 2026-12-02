// 実行ごとの一時 CODEX_HOME の片付けが失敗しても、実行の結果を失敗にしないことのテスト。
// Windows で Codex の sqlite（goals_1.sqlite）が閉じきらず、rm が EBUSY を返した不具合の再現。
// node:fs/promises の rm だけを差し替え、一時ホーム（agent-guild-codex-）の再帰削除で EBUSY を返す。

import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fsState = vi.hoisted(() => ({ busy: false, calls: [] as { path: string; options: unknown }[] }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const rm: typeof actual.rm = async (path, options) => {
    const target = String(path);
    if (basename(target).startsWith('agent-guild-codex-') && options?.recursive) {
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
    fsState.calls.length = 0;
    stderrText = '';
    root = await mkdtemp(join(tmpdir(), 'agent-guild-home-cleanup-test-'));
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
      stderrText += String(chunk);
      return true;
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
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

  it('前の実行の残りは、1日より古いものだけ消し、新しいものと関係ないフォルダは残す', async () => {
    const now = Date.now();
    const old = new Date(now - 25 * 60 * 60 * 1000);
    const stale = join(root, 'agent-guild-codex-stale');
    const fresh = join(root, 'agent-guild-codex-fresh');
    const other = join(root, 'other-old');
    for (const dir of [stale, fresh, other]) {
      await mkdir(dir);
      await writeFile(join(dir, 'goals_1.sqlite'), 'db');
    }
    await utimes(stale, old, old);
    await utimes(other, old, old);
    await sweepStaleIsolatedHomes(root, now);
    expect((await readdir(root)).sort()).toEqual(['agent-guild-codex-fresh', 'other-old']);
  });
});
