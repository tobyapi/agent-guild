import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { withIsolatedCodexHome } from './home.ts';

async function ambientHome(): Promise<{ root: string; home: string }> {
  const root = await mkdtemp(join(tmpdir(), 'agent-guild-home-test-'));
  const home = join(root, 'ambient');
  await mkdir(join(home, 'skills', 'ambient'), { recursive: true });
  await writeFile(join(home, 'auth.json'), '{"tokens":"desktop-login"}');
  await writeFile(join(home, 'config.toml'), '[mcp_servers.ambient]\ncommand = "connector"\n');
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

  it('API キー方式ではデスクトップのログインも持ち込まない', async () => {
    const ambient = await ambientHome();
    try {
      await withIsolatedCodexHome(
        { CODEX_HOME: ambient.home, OPENAI_API_KEY: 'api-key' },
        async ({ CODEX_HOME }) => {
          await expect(readFile(join(CODEX_HOME, 'auth.json'))).rejects.toMatchObject({ code: 'ENOENT' });
        },
      );
    } finally {
      await rm(ambient.root, { recursive: true, force: true });
    }
  });
});
