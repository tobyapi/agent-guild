// Grok Build の起動の設定: 実行ファイルの場所・版の見分け・環境変数・システムプロンプト・履歴の後片付け。
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  findGrokBuild,
  grokBuildEnv,
  grokBuildSystemPrompt,
  grokHome,
  isGrokBuildVersion,
  removePromptHistory,
} from './config.ts';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'guild-grok-build-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const NAME = process.platform === 'win32' ? 'grok.exe' : 'grok';

describe('grok を探す', () => {
  it('GUILD_GROK_BUILD_PATH の指定を最優先し、指定したファイルがなければ見つからない扱いにする', async () => {
    const file = join(root, 'custom-grok');
    await writeFile(file, '');
    expect(findGrokBuild({ GUILD_GROK_BUILD_PATH: file, PATH: '' })).toBe(file);
    expect(findGrokBuild({ GUILD_GROK_BUILD_PATH: join(root, 'missing'), PATH: root })).toBeNull();
  });

  it('PATH のフォルダ、次に公式のインストール先（$GROK_HOME/bin）から探す', async () => {
    const home = join(root, 'grok-home');
    await mkdir(join(home, 'bin'), { recursive: true });
    await writeFile(join(home, 'bin', NAME), '');
    expect(findGrokBuild({ PATH: '', GROK_HOME: home })).toBe(join(home, 'bin', NAME));
    await writeFile(join(root, NAME), '');
    expect(findGrokBuild({ PATH: root, GROK_HOME: home })).toBe(join(root, NAME));
  });
});

describe('Grok Build かどうか', () => {
  it('grok --version の形（grok 版 (コミット)）だけを Grok Build とみなす', () => {
    expect(isGrokBuildVersion('grok 2.1.0 (abc1234)\n')).toBe(true);
    expect(isGrokBuildVersion('grok 0.9.12')).toBe(true);
    expect(isGrokBuildVersion('grok-cli version 1.0')).toBe(false);
    expect(isGrokBuildVersion('')).toBe(false);
  });
});

describe('環境変数とシステムプロンプト', () => {
  it('利用者の環境を継ぐが、秘密らしい変数は渡さない。キーは渡すと決めたものだけ', () => {
    const env = grokBuildEnv('synthetic-key', {
      PATH: '/bin',
      HOME: '/home/me',
      XAI_API_KEY: 'ambient',
      GITHUB_TOKEN: 'secret',
    });
    expect(env).toMatchObject({
      PATH: '/bin',
      HOME: '/home/me',
      XAI_API_KEY: 'synthetic-key',
      GROK_DISABLE_AUTOUPDATER: '1',
      GROK_SUBAGENTS: '0',
      GROK_WRITE_FILE: '0',
      GROK_WEB_FETCH: '0',
    });
    expect(env).not.toHaveProperty('GITHUB_TOKEN');
  });

  it('キーを渡さないときは置かない。モデルは環境変数では決めない（利用者の既定はそのまま）', () => {
    const env = grokBuildEnv(null, { XAI_API_KEY: 'ambient', GROK_DEFAULT_MODEL: 'x' });
    expect(env).not.toHaveProperty('XAI_API_KEY');
    expect(env.GROK_DEFAULT_MODEL).toBe('x');
  });

  it('人格とルールをそのままシステムプロンプトにし、道具がないことを添える', () => {
    const text = grokBuildSystemPrompt('あなたはハルです');
    expect(text.startsWith('あなたはハルです\n')).toBe(true);
    expect(text).toContain('no tools');
  });
});

describe('履歴の後片付け', () => {
  it('grok の場所は GROK_HOME、なければ ~/.grok', () => {
    expect(grokHome({ GROK_HOME: root })).toBe(root);
    expect(grokHome({}, 'win32').endsWith('\\.grok')).toBe(true);
  });

  it('作業場所の発言の履歴（sessions/<URL エンコードした作業場所>）だけを消す', async () => {
    const cwd = join(root, 'work', 'grok-build-abc');
    const sessions = join(root, 'sessions');
    await mkdir(join(sessions, encodeURIComponent(cwd)), { recursive: true });
    await writeFile(join(sessions, encodeURIComponent(cwd), 'prompt_history.jsonl'), '{}\n');
    await mkdir(join(sessions, encodeURIComponent(join(root, 'other'))), { recursive: true });
    await removePromptHistory(cwd, { GROK_HOME: root });
    expect(await readdir(sessions)).toEqual([encodeURIComponent(join(root, 'other'))]);
    await expect(removePromptHistory(cwd, { GROK_HOME: root })).resolves.toBeUndefined();
  });
});
