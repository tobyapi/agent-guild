// claude update の実行を、偽の Claude Code（npm の形の cli.js）で確かめる。本物は動かさない。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { updateClaude } from './update.ts';

/** version.txt の版を答え、update で onUpdate を動かす偽の CLI。受け取った引数を args.txt に残す */
function fakeClaude(onUpdate: string, version = '2.1.319') {
  const root = mkdtempSync(join(tmpdir(), 'guild-claude-update-'));
  const pkg = join(root, 'node_modules', '@anthropic-ai', 'claude-code');
  mkdirSync(pkg, { recursive: true });
  writeFileSync(join(root, 'claude.cmd'), '');
  writeFileSync(join(root, 'version.txt'), version);
  const cli = join(pkg, 'cli.js');
  writeFileSync(
    cli,
    `const fs = require('node:fs');
const root = ${JSON.stringify(root)};
const file = (name) => root + '/' + name;
const args = process.argv.slice(2);
fs.appendFileSync(file('args.txt'), JSON.stringify(args) + '\\n');
if (args[0] === '--version') console.log(fs.readFileSync(file('version.txt'), 'utf8') + ' (Claude Code)');
else { ${onUpdate} }
`,
  );
  // npm のファイルの更新時刻は、版が変わっても同じ
  utimesSync(cli, 499162500, 499162500);
  const env = { PATH: root };
  return {
    env,
    calls: () => readFileSync(join(root, 'args.txt'), 'utf8').trim().split('\n'),
    untouched: () => !existsSync(join(root, 'args.txt')),
    update: (overrides: { env?: NodeJS.ProcessEnv; timeoutMs?: number; signal?: AbortSignal } = {}) =>
      updateClaude(
        { signal: overrides.signal ?? new AbortController().signal },
        { env: overrides.env ?? env, platform: 'win32', home: root, timeoutMs: overrides.timeoutMs },
      ),
  };
}

const RETRY = 'ほかで開いている Claude Code を閉じてから、もう一度押してください。';
const HANG = 'setInterval(() => {}, 1000);';

// node を何度も起動するので、混んでいるときのために長めに待つ
describe('updateClaude', { timeout: 30_000 }, () => {
  it('引数 update だけを渡し、前と後の版を返す', async () => {
    const claude = fakeClaude("fs.writeFileSync(file('version.txt'), '2.1.358');");
    await expect(claude.update()).resolves.toEqual({ status: 'updated', before: '2.1.319', after: '2.1.358' });
    expect(claude.calls()).toEqual(['["--version"]', '["update"]', '["--version"]']);
  });

  it('版が同じで、CLI が最新だと答えたときだけ「最新」にする', async () => {
    const latest = fakeClaude("console.log('Claude Code is up to date (2.1.319)');");
    await expect(latest.update()).resolves.toEqual({ status: 'latest', version: '2.1.319' });
  });

  it('失敗したら、CLI の出力から理由を選び、押し直しの案内を添える', async () => {
    const claude = fakeClaude(
      `console.error("Couldn't install the update\\nTry running \\"claude doctor\\" for diagnostics"); process.exitCode = 1;`,
    );
    await expect(claude.update()).rejects.toThrow(
      `版が 2.1.319 から変わりませんでした（Couldn't install the update）。${RETRY}`,
    );
  });

  it('起動できなければ、パスを出さずにエラーコードだけを出す', async () => {
    const root = mkdtempSync(join(tmpdir(), 'guild-claude-secret-name-'));
    const broken = join(root, process.platform === 'win32' ? 'claude.exe' : 'claude');
    writeFileSync(broken, 'not a program');
    const error: unknown = await updateClaude(
      { signal: new AbortController().signal },
      { env: { PATH: root }, home: root },
    ).catch((reason: unknown) => reason);
    expect(String(error)).toMatch(/Claude Code を起動できませんでした（[A-Z]+）。ほかで開いている/);
    expect(String(error)).not.toContain('secret-name');
  });

  it('時間切れと中断では、子のプロセスを止めて失敗にする', async () => {
    await expect(fakeClaude(HANG).update({ timeoutMs: 1500 })).rejects.toMatchObject({
      code: 'timeout',
      message: `時間内に終わらなかったので、更新を打ち切りました。${RETRY}`,
    });
    const abort = new AbortController();
    setTimeout(() => abort.abort(), 1500);
    await expect(fakeClaude(HANG).update({ signal: abort.signal })).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('GUILD_CLAUDE_PATH で指定されていれば、何も動かさない', async () => {
    const claude = fakeClaude('');
    const error = claude.update({ env: { ...claude.env, GUILD_CLAUDE_PATH: 'C:/pinned/claude.exe' } });
    await expect(error).rejects.toThrow('GUILD_CLAUDE_PATH');
    await expect(error).rejects.not.toThrow(RETRY);
    expect(claude.untouched()).toBe(true);
  });

  it('利用者の環境に入っていなければ失敗にする（SDK の同梱は使わない）', async () => {
    const claude = fakeClaude('');
    await expect(claude.update({ env: { PATH: '' } })).rejects.toThrow(/^Claude Code が見つかりません。$/);
    expect(claude.untouched()).toBe(true);
  });
});
