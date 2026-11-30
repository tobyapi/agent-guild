import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { withIsolatedCodexHome } from './home.ts';

/** テスト用の auth.json（本物の値は使わない）。Codex の形に合わせ、tokens に account_id と refresh_token を持たせる。 */
function authJson(refreshToken: string, accountId = 'account-test'): string {
  return JSON.stringify({ tokens: { account_id: accountId, refresh_token: refreshToken } });
}
const DESKTOP_AUTH = authJson('desktop-login');

async function ambientHome(): Promise<{ root: string; home: string }> {
  const root = await mkdtemp(join(tmpdir(), 'agent-guild-home-test-'));
  const home = join(root, 'ambient');
  await mkdir(join(home, 'skills', 'ambient'), { recursive: true });
  await writeFile(join(home, 'auth.json'), DESKTOP_AUTH);
  await mkdir(join(home, 'plugins', 'ambient'), { recursive: true });
  await writeFile(
    join(home, 'config.toml'),
    '[mcp_servers.ambient]\ncommand = "connector"\n[apps.ambient]\nenabled = true\n[plugins.ambient]\nenabled = true\n',
  );
  await writeFile(join(home, 'skills', 'ambient', 'SKILL.md'), 'ambient skill');
  return { root, home };
}

describe('isolated Codex home', () => {
  it('デスクトップのログインだけを引き継ぎ、利用者の設定・スキルを見せず、実行後に消す', async () => {
    const ambient = await ambientHome();
    let isolatedHome = '';
    try {
      await expect(
        withIsolatedCodexHome({ CODEX_HOME: ambient.home, PATH: '/bin' }, async (env) => {
          isolatedHome = env.CODEX_HOME;
          expect(isolatedHome).not.toBe(ambient.home);
          expect(env.PATH).toBe('/bin');
          expect(await readFile(join(isolatedHome, 'auth.json'), 'utf8')).toContain('desktop-login');
          expect(await readdir(isolatedHome)).toEqual(['auth.json']);
          await expect(readFile(join(isolatedHome, 'config.toml'))).rejects.toMatchObject({ code: 'ENOENT' });
          await expect(readFile(join(isolatedHome, 'skills', 'ambient', 'SKILL.md'))).rejects.toMatchObject({
            code: 'ENOENT',
          });
        }),
      ).resolves.toBeUndefined();
      expect(existsSync(isolatedHome)).toBe(false);
      expect(await readFile(join(ambient.home, 'config.toml'), 'utf8')).toContain('mcp_servers.ambient');
    } finally {
      await rm(ambient.root, { recursive: true, force: true });
    }
  });

  it('実行中に更新されたログインは、元の auth.json へ書き戻す（失敗した実行でも）', async () => {
    const ambient = await ambientHome();
    const refreshed = authJson('refreshed-login');
    let isolatedHome = '';
    try {
      await expect(
        withIsolatedCodexHome({ CODEX_HOME: ambient.home }, async ({ CODEX_HOME }) => {
          isolatedHome = CODEX_HOME;
          await writeFile(join(CODEX_HOME, 'auth.json'), refreshed);
          throw new Error('run failed after refresh');
        }),
      ).rejects.toThrow('run failed after refresh');
      expect(isolatedHome).not.toBe('');
      expect(existsSync(isolatedHome)).toBe(false);
      expect(await readFile(join(ambient.home, 'auth.json'), 'utf8')).toBe(refreshed);
      expect((await readdir(ambient.home)).sort()).toEqual(['auth.json', 'config.toml', 'plugins', 'skills']);
    } finally {
      await rm(ambient.root, { recursive: true, force: true });
    }
  });

  it('ログインが変わっていなければ、元の auth.json に書かない', async () => {
    const ambient = await ambientHome();
    const auth = join(ambient.home, 'auth.json');
    try {
      const old = new Date('2020-01-01T00:00:00Z');
      await utimes(auth, old, old);
      await withIsolatedCodexHome({ CODEX_HOME: ambient.home }, () => Promise.resolve('ok'));
      expect((await stat(auth)).mtimeMs).toBe(old.getTime());
      expect(await readFile(auth, 'utf8')).toBe(DESKTOP_AUTH);
    } finally {
      await rm(ambient.root, { recursive: true, force: true });
    }
  });

  it('実行中に元の auth.json がほかで更新されていたら、そちらを上書きしない', async () => {
    const ambient = await ambientHome();
    const auth = join(ambient.home, 'auth.json');
    try {
      await withIsolatedCodexHome({ CODEX_HOME: ambient.home }, async ({ CODEX_HOME }) => {
        await writeFile(join(CODEX_HOME, 'auth.json'), authJson('refreshed-here'));
        await writeFile(auth, authJson('refreshed-elsewhere'));
      });
      expect(await readFile(auth, 'utf8')).toBe(authJson('refreshed-elsewhere'));
    } finally {
      await rm(ambient.root, { recursive: true, force: true });
    }
  });

  it('ほかの実行が書き戻し中（ロックあり）なら待ち、取れなければ書かない', async () => {
    const ambient = await ambientHome();
    const auth = join(ambient.home, 'auth.json');
    const lock = join(ambient.home, 'auth.json.agent-guild.lock');
    try {
      await writeFile(lock, '');
      await withIsolatedCodexHome({ CODEX_HOME: ambient.home }, async ({ CODEX_HOME }) => {
        await writeFile(join(CODEX_HOME, 'auth.json'), authJson('refreshed-here'));
      });
      expect(await readFile(auth, 'utf8')).toBe(DESKTOP_AUTH);
      expect(existsSync(lock)).toBe(true);
    } finally {
      await rm(ambient.root, { recursive: true, force: true });
    }
  });

  it.each([
    ['JSON として読めない（書きかけ）', '{"tokens":{"account_id":"account-test","refresh'],
    ['refresh_token がない', JSON.stringify({ tokens: { account_id: 'account-test' } })],
    ['refresh_token が空', authJson('')],
    ['tokens がない', JSON.stringify({ OPENAI_API_KEY: null })],
    ['account_id が写したときと違う', authJson('refreshed-other', 'account-other')],
    ['account_id がない', JSON.stringify({ tokens: { refresh_token: 'refreshed-no-account' } })],
  ])('一時の auth.json の中身がおかしければ書き戻さない: %s', async (_case, broken) => {
    const ambient = await ambientHome();
    const auth = join(ambient.home, 'auth.json');
    try {
      await withIsolatedCodexHome({ CODEX_HOME: ambient.home }, async ({ CODEX_HOME }) => {
        await writeFile(join(CODEX_HOME, 'auth.json'), broken);
      });
      expect(await readFile(auth, 'utf8')).toBe(DESKTOP_AUTH);
      expect((await readdir(ambient.home)).sort()).toEqual(['auth.json', 'config.toml', 'plugins', 'skills']);
    } finally {
      await rm(ambient.root, { recursive: true, force: true });
    }
  });

  it('写した auth.json に account_id がなければ、更新後に account_id があっても書き戻さない', async () => {
    const ambient = await ambientHome();
    const auth = join(ambient.home, 'auth.json');
    const original = JSON.stringify({ tokens: { refresh_token: 'desktop-no-account' } });
    try {
      await writeFile(auth, original);
      await withIsolatedCodexHome({ CODEX_HOME: ambient.home }, async ({ CODEX_HOME }) => {
        await writeFile(join(CODEX_HOME, 'auth.json'), authJson('refreshed-login'));
      });
      expect(await readFile(auth, 'utf8')).toBe(original);
    } finally {
      await rm(ambient.root, { recursive: true, force: true });
    }
  });

  it('API キー方式ではデスクトップのログインも持ち込まない', async () => {
    const ambient = await ambientHome();
    try {
      await withIsolatedCodexHome({ CODEX_HOME: ambient.home, OPENAI_API_KEY: 'api-key' }, async ({ CODEX_HOME }) => {
        await expect(readFile(join(CODEX_HOME, 'auth.json'))).rejects.toMatchObject({ code: 'ENOENT' });
      });
    } finally {
      await rm(ambient.root, { recursive: true, force: true });
    }
  });
});
