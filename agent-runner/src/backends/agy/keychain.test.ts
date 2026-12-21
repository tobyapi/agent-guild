// macOS で保存済みの Google ログインを読ませるための、一時 HOME のキーチェーンへのリンク（本物のキーチェーンには触れない）。
import { lstat, mkdir, mkdtemp, readFile, readlink, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { agyHome, prepareAgyHome } from './config.ts';
import { keychainUserEnv, releaseLoginKeychain, shareLoginKeychain } from './keychain.ts';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'guild-agy-keychain-'));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('macOS のキーチェーンへのリンク', () => {
  it('macOS だけ、一時 HOME の Library/Keychains に利用者のキーチェーンの場所へのリンクを置き、外すときは先をたどらない', async () => {
    const real = join(root, 'real');
    await mkdir(join(real, 'Library', 'Keychains'), { recursive: true });
    await writeFile(join(real, 'Library', 'Keychains', 'login.keychain-db'), 'keep');
    const paths = agyHome(join(root, 'home'));
    await prepareAgyHome(paths, { systemPrompt: 'p', tools: [], apiKey: false });
    await shareLoginKeychain(paths, 'darwin', real);
    const link = join(paths.home, 'Library', 'Keychains');
    expect((await lstat(link)).isSymbolicLink()).toBe(true);
    expect(await readlink(link)).toBe(join(real, 'Library', 'Keychains'));
    await releaseLoginKeychain(paths);
    await expect(lstat(link)).rejects.toThrow();
    await rm(paths.home, { recursive: true, force: true });
    expect(await readFile(join(real, 'Library', 'Keychains', 'login.keychain-db'), 'utf8')).toBe('keep');
  });

  it('ほかの OS では何もしない。リンクがなければ外すのも何もしない', async () => {
    const paths = agyHome(join(root, 'home'));
    await prepareAgyHome(paths, { systemPrompt: 'p', tools: [], apiKey: false });
    for (const platform of ['win32', 'linux'] as const) await shareLoginKeychain(paths, platform, join(root, 'real'));
    await expect(lstat(join(paths.home, 'Library'))).rejects.toThrow();
    await expect(releaseLoginKeychain(paths)).resolves.toBeUndefined();
  });
});

describe('キーチェーンの持ち主の名前', () => {
  it('macOS でキーなしのときだけ USER・LOGNAME を継ぐ。妙な値は継がない', () => {
    expect(keychainUserEnv('darwin', null, { USER: 'haru' })).toEqual({ USER: 'haru', LOGNAME: 'haru' });
    expect(keychainUserEnv('darwin', null, { LOGNAME: 'haru' })).toEqual({ USER: 'haru', LOGNAME: 'haru' });
    expect(keychainUserEnv('darwin', 'k', { USER: 'haru' })).toEqual({});
    expect(keychainUserEnv('darwin', null, { USER: 'a b;c' })).toEqual({});
    expect(keychainUserEnv('linux', null, { USER: 'haru' })).toEqual({});
    expect(keychainUserEnv('win32', null, { USER: 'haru' })).toEqual({});
  });
});
