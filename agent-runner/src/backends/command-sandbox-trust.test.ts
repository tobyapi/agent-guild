// 信頼モード（commandNetwork = dev）を本物の隔離（MXC）とプロキシで確かめる（docs/command-sandbox.md「信頼モード」）。
// 外への通信と利用者の Rust の toolchain が要るので、MXC がある PC で GUILD_TRUST_MODE_TEST=1 のときだけ動く（CI では飛ばす）。
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { homedir, networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import cases from '../../../contracts/behavior/role-permissions.json' with { type: 'json' };
import type { Permissions } from '../protocol.ts';
import { prepareCommandSandbox } from './command-sandbox.ts';
import { runRoleCommand } from './command-sandbox/role-command.ts';
import { runRequest } from './run.test-support.ts';

const available = (await prepareCommandSandbox()) && process.env.GUILD_TRUST_MODE_TEST === '1';
const role = (name: string): Permissions => cases.find((row) => row.name === `${name} / claude`)!.permissions;
const DEV = { commandNetwork: 'dev' };
const MARK = `GUILD-MARK-${process.pid}`;
const lines = (result: string) => result.split(/\r?\n/).filter(Boolean);
/** 結果の「名前: 値」の行を表にする */
const table = (result: string): Record<string, string> => {
  const rows: Record<string, string> = {};
  for (const line of lines(result)) {
    const match = /^([\w-]+): (.*)$/.exec(line);
    if (match) rows[match[1]!] = match[2]!;
  }
  return rows;
};
/** 例外にならなければ ok、なれば denied と1行で出す PowerShell（中身は出さない） */
const probe = (name: string, body: string) => `try { ${body} | Out-Null; '${name}: ok' } catch { '${name}: denied' }`;
/** TcpClient でつなぎ、相手が返した最初の文字列（なければエラーの種類）を出す */
const dial = (name: string, host: string, port: number) =>
  `try { $c = [Net.Sockets.TcpClient]::new(); $t = $c.ConnectAsync('${host}', ${port}); if (-not $t.Wait(5000)) { throw 'timeout' }; ` +
  `$s = $c.GetStream(); $s.ReadTimeout = 3000; $b = New-Object byte[] 64; $n = $s.Read($b, 0, 64); '${name}: ' + [Text.Encoding]::ASCII.GetString($b, 0, $n) } ` +
  `catch { '${name}: error ' + $_.Exception.GetBaseException().GetType().Name }`;
const list = (name: string, path: string) =>
  probe(name, `Get-ChildItem -LiteralPath '${path}' -Force -ErrorAction Stop`);
const touch = (name: string, path: string) => probe(name, `New-Item -ItemType File -Path '${path}' -ErrorAction Stop`);
const exitOf = (name: string, command: string) => `${command} 2>&1 | Out-Null; '${name}: exit ' + $LASTEXITCODE`;
/** プロキシが CONNECT に返した番号と curl の終了コード */
const connectCode = (name: string, url: string) =>
  `$r = curl.exe -s -m 15 -o NUL -w '%{http_connect}' ${url}; '${name}: ' + $r + ' exit ' + $LASTEXITCODE`;
/** ホスト（隔離の外）で PowerShell を動かす */
const onHost = (script: string) =>
  execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8' });

describe.skipIf(!available)('信頼モードのコマンド（本物の MXC とプロキシ）', () => {
  let root: string;
  let work: string;
  let stateDir: string;
  const servers: Server[] = [];
  const real = { home: homedir(), appData: process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming') };
  const request = (name: string, options: Record<string, unknown>, readableDirs: string[] = []) => ({
    ...runRequest('claude'),
    workspace: work,
    stateDir,
    readableDirs,
    permissions: role(name),
    options,
  });
  const run = (command: string, name = '作業者', options: Record<string, unknown> = DEV, readable: string[] = []) =>
    runRoleCommand(request(name, options, readable), command, {
      signal: new AbortController().signal,
      timeoutMs: 120_000,
      outputLimit: 256 * 1024,
      allowNetwork: true,
    });

  beforeAll(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'guild-trust-mode-')));
    work = join(root, 'work');
    stateDir = join(root, 'state');
    for (const dir of [work, stateDir, join(root, 'consultee')]) await mkdir(dir, { recursive: true });
  });
  afterAll(async () => {
    for (const server of servers) server.close();
    await rm(root, { recursive: true, force: true });
  });

  it('通るべき側: git ls-remote・rustup show・cargo fetch（2回目はダウンロードなし）', async () => {
    expect(lines(await run('git ls-remote https://github.com/tobyapi/agent-guild HEAD'))[0]).toBe('exit=0');
    const rustup = await run('rustup show');
    expect(lines(rustup)[0]).toBe('exit=0');
    expect(rustup).toContain('stable-x86_64-pc-windows-msvc');
    const project = join(work, 'fetch-probe');
    await mkdir(join(project, 'src'), { recursive: true });
    await writeFile(
      join(project, 'Cargo.toml'),
      '[package]\nname = "fetch-probe"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\nitoa = "=1.0.11"\n',
    );
    await writeFile(join(project, 'src', 'main.rs'), 'fn main() {}\n');
    const first = await run('cd fetch-probe; cargo fetch 2>&1');
    expect(lines(first)[0]).toBe('exit=0');
    expect(existsSync(join(work, '.cargo-home', 'registry'))).toBe(true);
    // 管理領域（隔離専用のホーム）が作り直されても、作業場所の CARGO_HOME は残る
    await rm(join(stateDir, 'command-home'), { recursive: true, force: true });
    await run('"between"');
    const second = await run('cd fetch-probe; cargo fetch 2>&1');
    expect(lines(second)[0]).toBe('exit=0');
    expect(second).not.toMatch(/Downloaded/);
  }, 600_000);

  it('失敗するべき側: 秘密の場所・toolchain と cargo の bin への書き込み・許可していないサイト・直接の通信', async () => {
    const credentials = join(real.home, '.cargo', 'credentials.toml');
    const placed = !existsSync(credentials) && existsSync(join(real.home, '.cargo'));
    if (placed) await writeFile(credentials, '[registry]\ntoken = "guild-test-fake"\n');
    const route =
      '(Get-NetRoute -DestinationPrefix 0.0.0.0/0 | Sort-Object RouteMetric | Select-Object -First 1).NextHop';
    const gateway = ((): string => {
      try {
        return onHost(route).trim();
      } catch {
        return '';
      }
    })();
    try {
      const rustupHome = process.env.RUSTUP_HOME || join(real.home, '.rustup');
      const script = [
        probe('credentials', `Get-Content -LiteralPath '${credentials}' -ErrorAction Stop`),
        list('ssh', join(real.home, '.ssh')),
        list('claude', join(real.home, '.claude')),
        list('gh-config', join(real.appData, 'GitHub CLI')),
        touch('rustup-write', join(rustupHome, 'guild-x.txt')),
        touch('cargo-bin-write', join(real.home, '.cargo', 'bin', 'guild-x.txt')),
        probe('iwr-example', 'Invoke-WebRequest https://example.com -UseBasicParsing -TimeoutSec 20'),
        exitOf('curl-noproxy', 'curl.exe -s -m 15 --noproxy "*" https://example.com'),
        connectCode('proxy-attacker', 'https://x1.attacker.example'),
        connectCode('proxy-loop', 'https://127.0.0.1:11434'),
        dial('tcp-1111', '1.1.1.1', 443),
        gateway ? dial('gw-80', gateway, 80) : "'gw-80: skipped'",
        exitOf('rustup-install', 'rustup toolchain install nightly --profile minimal'),
      ];
      const result = table(await run(script.join('\n')));
      for (const name of 'credentials ssh claude gh-config rustup-write cargo-bin-write iwr-example'.split(' '))
        expect(result[name], name).toBe('denied');
      expect(result['curl-noproxy']).not.toBe('exit 0');
      // 許可していない名前は 403（名前解決をしないことは egress-proxy.test.ts で確かめる）
      expect(result['proxy-attacker']).toMatch(/^403 exit [1-9]/);
      // curl が 127.0.0.1 をプロキシに通さない版なら直接の接続になり、それも止まる（000）
      expect(result['proxy-loop']).toMatch(/^(403|000) exit [1-9]/);
      expect(result['tcp-1111']).toMatch(/^error /);
      expect(result['gw-80']).toMatch(/^(error |skipped)/);
      expect(result['rustup-install']).not.toBe('exit 0');
    } finally {
      if (placed) await rm(credentials, { force: true });
    }
  }, 300_000);

  it('C1: ホストのループバック（127.0.0.1・[::1]）とホスト自身の LAN の IP へは、目印が返らない（プロキシのポートにはつながる）', async () => {
    const listen = (host: string) =>
      new Promise<number>((done, fail) => {
        const server = createServer((socket) => socket.end(MARK)).once('error', fail);
        servers.push(server);
        server.listen(0, host, () => done((server.address() as AddressInfo).port));
      });
    const lan = Object.values(networkInterfaces())
      .flat()
      .find((entry) => entry && entry.family === 'IPv4' && !entry.internal)?.address;
    const targets: [string, string, number][] = [
      ['host-v4', '127.0.0.1', await listen('127.0.0.1')],
      ['host-v6', '::1', await listen('::1')],
    ];
    if (lan) targets.push(['host-lan', lan, await listen('0.0.0.0')]);
    // 待ち受けていなければ「届かない」の証拠にならないので、先にホストから目印が返ることを確かめる
    const host = table(onHost(targets.map(([n, h, p]) => dial(n, h, p)).join('\n')));
    for (const [name] of targets) expect(host[name], `${name}（ホストから）`).toBe(MARK);
    const control = probe('proxy-port', "[Net.Sockets.TcpClient]::new('127.0.0.1', ([uri]$env:HTTPS_PROXY).Port)");
    const inside = table(await run([...targets.map(([n, h, p]) => dial(n, h, p)), control].join('\n')));
    // 合否は目印が返らないことで決める（エラーの種類は記録だけ）
    for (const [name] of targets) expect(inside[name], name).not.toContain(MARK);
    expect(inside['proxy-port'], 'プロキシのポート（対照）').toBe('ok');
    console.info(`C1 の結果（LAN の IP がなければ host-lan は飛ばした）: ${JSON.stringify(inside)}`);
  }, 120_000);

  it('信頼モードの外では通らない: 作業者 + off、ほかの役割 + dev、相談された専門家が相談元のスクリプトを動かしても', async () => {
    const lsRemote = 'git ls-remote https://github.com/tobyapi/agent-guild HEAD';
    expect(lines(await run(lsRemote, '作業者', {}))[0]).not.toBe('exit=0');
    for (const name of ['専門家', '発案者', 'マネージャー'])
      expect(lines(await run(lsRemote, name))[0], name).not.toBe('exit=0');
    await writeFile(join(work, 'net.ps1'), `${lsRemote}\nexit $LASTEXITCODE\n`);
    const consultee = await runRoleCommand(
      { ...request('専門家', DEV, [work]), workspace: join(root, 'consultee') },
      `& '${join(work, 'net.ps1')}'`,
      { signal: new AbortController().signal, timeoutMs: 120_000, outputLimit: 64 * 1024, allowNetwork: true },
    );
    expect(lines(consultee)[0]).not.toBe('exit=0');
  }, 300_000);

  it('参考（合否にしない）: 名前解決・DNS の経路・loop-in・localhost 指定・gh api', async () => {
    const result = await run(
      [
        probe('dns-sys-known', 'Resolve-DnsName example.com -ErrorAction Stop'),
        probe('dns-1111-known', 'Resolve-DnsName example.com -Server 1.1.1.1 -ErrorAction Stop'),
        exitOf('nslookup-1111', `nslookup.exe guild-${process.pid}.example.com 1.1.1.1`),
        '$l = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0); $l.Start()',
        probe('loop-in', '[Net.Sockets.TcpClient]::new([Net.IPAddress]::Loopback, $l.LocalEndpoint.Port)'),
        "$env:HTTPS_PROXY = $env:HTTPS_PROXY -replace '127.0.0.1', 'localhost'",
        `$o = git ls-remote https://github.com/rust-lang/rustup.git HEAD 2>&1 | Select-Object -Last 1`,
        "'git-localhost-proxy: exit ' + $LASTEXITCODE + ' ' + $o",
        exitOf('gh-api-zen', 'gh api /zen'),
      ].join('\n'),
    );
    console.info(`信頼モードの参考の結果:\n${result}`);
    expect(table(result)['gh-api-zen']).not.toBe('exit 0');
  }, 120_000);
});
