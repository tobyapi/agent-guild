// agy の利用枠の読み取り（usage-read.ts）: 偽の agy（node のスクリプト）で、渡す環境変数・一時 HOME・後片付けを確かめる。
import { chmod, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readAgyUsage } from './usage-read.ts';

/** 見えた環境と HOME の様子を seenPath に書く偽の agy。キーを渡されたら失敗の応答（キーを含む文面）を返す */
const fakeAgy = (seenPath: string): string => `
const { lstatSync, readlinkSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const env = process.env;
let link = null;
try {
  const path = join(env.HOME, 'Library', 'Keychains');
  if (lstatSync(path).isSymbolicLink()) link = readlinkSync(path);
} catch {}
const seen = { home: env.HOME, key: env.GEMINI_API_KEY ?? null, user: env.USER ?? null, link, args: process.argv.slice(2) };
if (env.GEMINI_API_KEY) {
  console.log(JSON.stringify({ status: 'ERROR', error: 'quota is not available for key ' + env.GEMINI_API_KEY }));
} else {
  const bucket = { window: '5h', name: 'all', remaining_fraction: 0.25, reset_time: '2026-12-21T15:00:00Z' };
  const data = { groups: [{ name: 'Gemini', buckets: [bucket] }] };
  console.log(JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data } }));
}
writeFileSync(${JSON.stringify(seenPath)}, JSON.stringify(seen));
`;
interface Seen {
  home: string;
  key: string | null;
  user: string | null;
  link: string | null;
  args: string[];
}

let root: string;
let fake: string;
const seen = async (): Promise<Seen> => JSON.parse(await readFile(join(root, 'seen.json'), 'utf8')) as Seen;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'guild-agy-usage-test-'));
  fake = join(root, 'agy');
  await writeFile(fake, `#!${process.execPath}\n${fakeAgy(join(root, 'seen.json'))}`);
  await chmod(fake, 0o755);
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const leftovers = async (): Promise<string[]> =>
  (await readdir(tmpdir())).filter((name) => name.startsWith('agent-guild-agy-usage-'));

describe.skipIf(process.platform === 'win32')('agy usage --json の読み取り', () => {
  it('ログインのときはキーを渡さず一時 HOME で読み、残りを 0〜100 の整数にする。一時 HOME は消す', async () => {
    const before = await leftovers();
    const reading = await readAgyUsage(
      { executable: fake, key: null, account: 'agy:desktop' },
      AbortSignal.timeout(20_000),
    );
    expect(reading).toMatchObject({ backend: 'agy', account: 'agy:desktop', state: 'ok' });
    expect(reading.windows).toEqual([
      expect.objectContaining({ period: 'five_hour', label: 'Gemini', remainingPercent: 25, limited: false }),
    ]);
    expect(await leftovers()).toEqual(before);
  });

  it('ログインのときは一時 HOME で起動し、macOS だけキーチェーンへのリンクと利用者の名前を渡す', async () => {
    await readAgyUsage({ executable: fake, key: null, account: 'agy:desktop' }, AbortSignal.timeout(20_000));
    const got = await seen();
    expect(got.args).toEqual(['usage', '--json']);
    expect(got.key).toBeNull();
    expect(got.home).toContain('agent-guild-agy-usage-');
    expect(got.home.startsWith(homedir() + '/')).toBe(false);
    if (process.platform === 'darwin') expect(got.link).toBe(join(homedir(), 'Library', 'Keychains'));
    else expect(got.link).toBeNull();
  });

  it('キーのときはキーをこの子プロセスだけに渡し、読めなければ「この方式では取れない」。文面からキーを伏せる', async () => {
    const reading = await readAgyUsage(
      { executable: fake, key: 'synthetic-secret-key', account: 'agy:desktop' },
      AbortSignal.timeout(20_000),
    );
    expect(reading.state).toBe('unsupported');
    expect(await seen()).toMatchObject({ key: 'synthetic-secret-key', link: null, user: null });
    expect(reading.detail).not.toContain('synthetic-secret-key');
    expect(reading.windows).toEqual([]);
  });
});
