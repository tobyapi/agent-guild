// agy（Antigravity CLI）の起動の設定: 実行ファイルの場所・引数・環境変数・専用エージェントの定義。
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  AGY_AGENT,
  agentDefinition,
  agyAcpArgs,
  agyEnv,
  agyHome,
  agyPrintArgs,
  agySettings,
  findAgy,
  prepareAgyHome,
} from './config.ts';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'guild-agy-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const NAME = process.platform === 'win32' ? 'agy.exe' : 'agy';

describe('agy を探す', () => {
  it('GUILD_AGY_PATH の指定を最優先し、指定したファイルがなければ見つからない扱いにする', async () => {
    const file = join(root, 'custom-agy');
    await writeFile(file, '');
    expect(findAgy({ GUILD_AGY_PATH: file, PATH: '' })).toBe(file);
    expect(findAgy({ GUILD_AGY_PATH: join(root, 'missing'), PATH: root })).toBeNull();
  });

  it('PATH のフォルダから探す', async () => {
    await writeFile(join(root, NAME), '');
    expect(findAgy({ PATH: root, LOCALAPPDATA: join(root, 'none') })).toBe(join(root, NAME));
  });

  it.runIf(process.platform === 'win32')(
    'Windows では公式のインストール先（%LOCALAPPDATA%\\agy\\bin）も探す',
    async () => {
      await mkdir(join(root, 'agy', 'bin'), { recursive: true });
      await writeFile(join(root, 'agy', 'bin', 'agy.exe'), '');
      expect(findAgy({ PATH: '', LOCALAPPDATA: root }, 'win32')).toBe(join(root, 'agy', 'bin', 'agy.exe'));
    },
  );
});

describe('起動の引数と環境変数', () => {
  it('会話は専用エージェントの print モードで、入出力は stream-json。スラッシュコマンドは展開させない', () => {
    expect(agyPrintArgs('gemini-4-neon-high', 'linux')).toEqual([
      '--agent',
      AGY_AGENT,
      '--model',
      'gemini-4-neon-high',
      '--output-format',
      'stream-json',
      '--input-format',
      'stream-json',
      '--disable-slash-commands',
      '--log-file',
      '/dev/null',
    ]);
    expect(agyPrintArgs('gemini-4-neon', 'win32').at(-1)).toBe('NUL');
    expect(() => agyPrintArgs('--dangerously-skip-permissions')).toThrow();
    expect(() => agyPrintArgs('bad\nmodel')).toThrow();
  });

  it('読ませるフォルダは --add-dir で足す（絶対パスだけ。- で始まる値や相対パスは受けない）', () => {
    const dir = join(root, 'ws');
    expect(agyPrintArgs('gemini-4-neon', 'linux', [dir]).slice(0, 4)).toEqual(['--add-dir', dir, '--agent', AGY_AGENT]);
    expect(agyPrintArgs('gemini-4-neon', 'linux')).not.toContain('--add-dir');
    expect(() => agyPrintArgs('gemini-4-neon', 'linux', ['--dangerously-skip-permissions'])).toThrow();
    expect(() => agyPrintArgs('gemini-4-neon', 'linux', ['relative'])).toThrow();
  });

  it('ログインの確認は ACP で、テレメトリとログを切る', () => {
    expect(agyAcpArgs('darwin')).toEqual(['acp', '--disable-telemetry', '--log-file', '/dev/null']);
    expect(agyAcpArgs('win32')).toEqual(['acp', '--disable-telemetry', '--log-file', 'NUL']);
  });

  it('macOS・Linux: 利用者の環境は継がず、キーはこの子プロセスにだけ渡す', () => {
    const env = agyEnv(agyHome('/state/home'), 'synthetic-key', 'linux', {});
    expect(env).toMatchObject({
      HOME: '/state/home',
      GEMINI_API_KEY: 'synthetic-key',
      AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
    });
    expect(Object.keys(env).sort()).toEqual(
      ['AGY_CLI_DISABLE_AUTO_UPDATE', 'GEMINI_API_KEY', 'HOME', 'LANG', 'NO_COLOR', 'PATH', 'SHELL', 'TMPDIR'].sort(),
    );
  });

  it('macOS: ログインのときだけ利用者の名前（USER・LOGNAME）を継ぐ。キーのときは継がない', () => {
    const login = agyEnv(agyHome('/state/home'), null, 'darwin', { USER: 'haru', SECRET_TOKEN: 'x' });
    expect(login).toMatchObject({ HOME: '/state/home', USER: 'haru', LOGNAME: 'haru' });
    expect(login).not.toHaveProperty('GEMINI_API_KEY');
    expect(login).not.toHaveProperty('SECRET_TOKEN');
    expect(agyEnv(agyHome('/state/home'), 'k', 'darwin', { USER: 'haru' })).not.toHaveProperty('USER');
    expect(agyEnv(agyHome('/state/home'), null, 'darwin', { USER: 'a b;c' })).not.toHaveProperty('USER');
    expect(agyEnv(agyHome('/state/home'), null, 'linux', { USER: 'haru' })).not.toHaveProperty('USER');
  });

  it('Windows: 一時 HOME を USERPROFILE に渡し、通信に要る SystemRoot だけ継ぐ。キーがなければ渡さない', () => {
    const env = agyEnv(agyHome('C:\\state\\home'), null, 'win32', { SystemRoot: 'D:\\Win', SECRET_TOKEN: 'x' });
    expect(env).toMatchObject({
      USERPROFILE: 'C:\\state\\home',
      HOME: 'C:\\state\\home',
      LOCALAPPDATA: 'C:\\state\\home\\AppData\\Local',
      SystemRoot: 'D:\\Win',
      PATH: 'D:\\Win\\System32;D:\\Win',
    });
    expect(env).not.toHaveProperty('GEMINI_API_KEY');
    expect(env).not.toHaveProperty('SECRET_TOKEN');
  });
});

describe('専用エージェントと一時 HOME', () => {
  it('渡した道具だけを書き、人格を本文に書く', () => {
    expect(agentDefinition('あなたはハルです', [])).toContain('\ntools: []\n---\nあなたはハルです\n');
    expect(agentDefinition('p', ['search_web'])).toContain('\ntools:\n  - search_web\n---\np\n');
    expect(() => agentDefinition('p', ['bad tool'])).toThrow();
  });

  it('権限の設定はログインでも API キーでも書く。modelProvider は API キーのときだけ', async () => {
    const paths = agyHome(join(root, 'home'));
    const settings = async (): Promise<Record<string, unknown>> =>
      JSON.parse(await readFile(join(paths.settingsDir, 'settings.json'), 'utf8')) as Record<string, unknown>;
    await prepareAgyHome(paths, { systemPrompt: 'あなたはハルです', tools: [], apiKey: false });
    expect(await readFile(join(paths.agentsDir, `${AGY_AGENT}.md`), 'utf8')).toContain('あなたはハルです');
    expect((await stat(join(paths.settingsDir, 'settings.json'))).isFile()).toBe(true);
    expect(await settings()).toEqual(agySettings(false));
    expect(await settings()).not.toHaveProperty('modelProvider');
    await prepareAgyHome(paths, { systemPrompt: 'p', tools: [], apiKey: true });
    expect(await settings()).toMatchObject({ modelProvider: 'gemini' });
  });

  it('agy の設定: default モード（auto にしない）・作業場所の外は触らない・書き込みとコマンドは deny', () => {
    const settings = agySettings(true);
    expect(settings).toMatchObject({
      agentMode: 'default',
      toolPermission: 'request-review',
      allowNonWorkspaceAccess: false,
    });
    const deny = (settings.permissions as { deny: string[] }).deny;
    expect(deny).toEqual(expect.arrayContaining(['write_file(*)', 'command(*)']));
    expect(deny.some((rule) => rule.startsWith('read_file'))).toBe(false);
    expect(agentDefinition('p', ['read_file'])).toContain('\ntools:\n  - read_file\n---\np\n');
  });
});
