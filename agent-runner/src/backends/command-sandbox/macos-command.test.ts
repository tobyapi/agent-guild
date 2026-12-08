import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claudeAdapter } from '../claude.ts';
import { commandDescription, handleCommand } from '../claude/command.ts';
import { prepareCommandSandbox } from '../command-sandbox.ts';
import { runRequest } from '../run.test-support.ts';
import { macosProfile } from './macos-profile.ts';
import { seatbeltEnv } from './macos-seatbelt.ts';
import { runRoleCommand } from './role-command.ts';

const isMac = process.platform === 'darwin';
const ready = isMac && (await prepareCommandSandbox());
const required = process.env.GUILD_REQUIRE_MACOS_SEATBELT === '1';

it.runIf(required)('実機検証を要求した場合は隔離が起動できること', () => expect(ready).toBe(true));

it('macOS の起動に必要な / とシェル選択だけを追加で読み取れる', () => {
  const profile = macosProfile({ readable: [], writable: [] });
  const rules = profile.split('\n');
  expect(rules).toContain('(allow file-read-data (literal "/"))');
  expect(rules).toContain('(allow file-read* (subpath "/private/var/select"))');
  expect(profile).not.toContain('(subpath "/")');
  expect(profile).not.toMatch(/\((?:literal|subpath) "\/Users(?:\/[^"]*)?"\)/);
  expect(rules.find((rule) => rule.startsWith('(allow process-exec '))).not.toContain('/private/var/select');
});

it('許可した場所・親のメタデータだけを指定し、ネットワーク・fork・認証環境を許可しない', () => {
  const profile = macosProfile({
    readable: ['/shared/artifact', '/work'],
    writable: ['/work'],
    denied: ['/work/private'],
  });
  expect(profile).toContain('(deny default)');
  expect(profile).toContain('(subpath "/shared/artifact")');
  expect(profile).toContain('(allow file-write* (subpath "/work"))');
  expect(profile).toContain('(deny file-read* file-read-metadata file-write* process-exec (subpath "/work/private"))');
  expect(profile).not.toContain('(allow file-read-metadata)');
  expect(profile).not.toMatch(/\(allow (network|process-fork|mach-lookup)/);
  expect(seatbeltEnv('/isolated')).toEqual({
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    HOME: '/isolated',
    TMPDIR: '/isolated',
    LANG: 'en_US.UTF-8',
  });
  expect(() => macosProfile({ readable: ['/invalid\npath'], writable: [] })).toThrow();
});

it.runIf(isMac)('Claude はこの Mac の検査結果に従い、制限付き通信を提供しない', () => {
  expect(claudeAdapter.info().capabilities.runCommands).toBe(ready);
  expect(claudeAdapter.info().options.map((option) => option.key)).not.toContain('commandNetwork');
  const req = runRequest('claude');
  const description = commandDescription({ permissions: req.permissions, options: { commandNetwork: 'dev' } });
  expect(description).toContain('/bin/sh');
  expect(description).toContain('ネットワークは使えません');
});

let root: string;
const request = () => ({
  ...runRequest('claude'),
  workspace: join(root, 'work'),
  stateDir: join(root, 'state'),
  readableDirs: [join(root, 'shared')],
});
const signal = new AbortController().signal;

describe.runIf(isMac)('Claude の macOS コマンド', () => {
  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'guild-macos-command-')));
    for (const dir of ['work', 'shared', 'outside', 'state']) await mkdir(join(root, dir));
    for (const dir of ['shared', 'outside']) await writeFile(join(root, dir, 'note'), dir);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  });

  it.skipIf(ready)('起動できないホストでは直接呼んでも実行されない', async () => {
    const result = await handleCommand(request(), 'printf changed > marker', signal);
    expect(result.isError).toBe(true);
    expect(await readdir(request().workspace)).toEqual([]);
  });

  it.skipIf(!ready)('通常のツールから、作業場所への書き込みと共有場所の読み取りだけが成功する', async () => {
    const req = request();
    const run = async (command: string) => (await handleCommand(req, command, signal)).content[0]!.text;
    expect(await run('printf done > result')).toContain('終了コード: 0');
    expect(await readFile(join(req.workspace, 'result'), 'utf8')).toBe('done');
    expect(await run('exec /bin/cat ../shared/note')).toContain('終了コード: 0\nshared');
    for (const command of [
      'printf x > ../shared/note',
      'exec /bin/cat ../outside/note',
      'printf x > ../outside/note',
      'printf x > ../state/marker',
    ])
      expect(await run(command)).not.toContain('終了コード: 0');
    expect(await readFile(join(root, 'outside/note'), 'utf8')).toBe('outside');
    expect(await readFile(join(root, 'shared/note'), 'utf8')).toBe('shared');
    req.permissions.writeFiles = false;
    expect(await run('printf x > blocked')).not.toContain('終了コード: 0');
    vi.stubEnv('GUILD_MAC_TEST_SECRET', 'fixture');
    expect(await run('test -z "$GUILD_MAC_TEST_SECRET" && printf ok > "$HOME/note"')).toContain('終了コード: 0');
    expect(await readdir(req.stateDir)).toEqual([]);
  });

  it.skipIf(!ready)(
    '到達可能なローカル TCP サーバーへの接続とパイプを拒否し、出力超過・時間切れ・中断で停止する',
    async () => {
      const req = request();
      const run = (command: string, overrides = {}) =>
        runRoleCommand(req, command, { signal, timeoutMs: 3000, outputLimit: 32768, ...overrides });
      let connections = 0;
      const server = createServer((socket) => {
        connections++;
        socket.end();
      });
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
      });
      try {
        const addr = server.address();
        if (!addr || typeof addr === 'string') throw new Error('missing port');
        const args = ['-z', '-w', '1', '127.0.0.1', String(addr.port)];
        await Promise.all([once(server, 'connection'), promisify(execFile)('/usr/bin/nc', args, { timeout: 2000 })]);
        expect(connections).toBe(1);
        const blocked = await run(`exec /usr/bin/nc ${args.join(' ')}`);
        expect(blocked).not.toMatch(/^exit=0\n/);
        expect(await run('exec /usr/bin/nc -h')).toMatch(/usage:/i);
        expect(connections).toBe(1);
        expect(await run('printf ok | /bin/cat')).not.toMatch(/^exit=0\n/);
        await expect(run('exec /usr/bin/yes', { outputLimit: 1024 })).rejects.toThrow('KiB');
        await expect(run('exec /bin/sleep 10', { timeoutMs: 100 })).rejects.toThrow('秒');
        await expect(run('exec /bin/sleep 10', { signal: AbortSignal.timeout(150) })).rejects.toMatchObject({
          code: 'cancelled',
        });
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    },
  );
});
