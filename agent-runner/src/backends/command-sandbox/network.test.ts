// 信頼モード（コマンドの通信）の隔離の設定（どの OS でも動く、純粋な関数の検査）。T0-def と同じ形であることを固定する。
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { devToolPaths, proxyEnv } from './network.ts';
import { containerConfig, type CommandScope } from './policy.ts';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'guild-sandbox-network-')));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const dir = (...parts: string[]): string => {
  const path = join(root, ...parts);
  mkdirSync(path, { recursive: true });
  return path;
};
const work = dir('data', 'agents', 'a1', 'work');
const peer = dir('data', 'agents', 'a0', 'work');
const home = dir('data', 'agents', 'a1', 'state', 'command-home');
const windows = dir('Windows');
const scope: CommandScope = { cwd: work, writable: [work], readable: [peer], home };

describe('containerConfig（信頼モード = プロキシ）', () => {
  const proxyUrl = 'http://127.0.0.1:50123';
  const userEnv = {
    SystemRoot: windows,
    PATH: '',
    LANG: 'ja',
    GH_TOKEN: 'secret',
    ANTHROPIC_API_KEY: 'secret',
    CLAUDE_CODE_OAUTH_TOKEN: 'secret',
    RUSTUP_HOME: 'D:\\elsewhere\\rustup',
    NO_PROXY: '*',
    no_proxy: '*',
    HTTPS_PROXY: 'http://user-proxy:8080',
  };
  const trusted: CommandScope = {
    ...scope,
    network: { mode: 'proxy', proxyUrl },
    env: { RUSTUP_HOME: 'C:\\Users\\me\\.rustup', CARGO_HOME: join(work, '.cargo-home') },
  };
  const config = containerConfig(trusted, 'cmd', userEnv, 30_000);
  const env = (config.process as { env: string[] }).env;

  it('T0-def と同じ形: 直接の外向きは拒否のまま、ingress の2つだけを開け、プロキシは IP の URL 1つだけ', () => {
    expect(config.network).toEqual({
      egress: { default: 'deny' },
      ingress: { default: 'allow', hostLoopback: 'allow' },
    });
    expect(config.runtimeConfig).toEqual({ networkProxy: proxyUrl });
    expect(JSON.stringify(config)).not.toContain('allowedProxyPeer');
    expect(config.processContainer).toMatchObject({ leastPrivilege: false, capabilities: [] });
    // 形が変わったら、ホストのループバックに届かないという結論（docs/command-sandbox.md）は確かめ直しになる
    expect({ network: config.network, runtimeConfig: config.runtimeConfig }).toMatchInlineSnapshot(`
      {
        "network": {
          "egress": {
            "default": "deny",
          },
          "ingress": {
            "default": "allow",
            "hostLoopback": "allow",
          },
        },
        "runtimeConfig": {
          "networkProxy": "http://127.0.0.1:50123",
        },
      }
    `);
  });

  it('プロキシの変数は4つで、どれもプロキシと同じ IP の URL。NO_PROXY は渡さない', () => {
    const proxies = env.filter((entry) => /^(https?_proxy|no_proxy)=/i.test(entry)).sort();
    expect(proxies).toEqual(
      [`HTTPS_PROXY=${proxyUrl}`, `HTTP_PROXY=${proxyUrl}`, `http_proxy=${proxyUrl}`, `https_proxy=${proxyUrl}`].sort(),
    );
    expect(env.some((entry) => entry.includes('localhost'))).toBe(false);
  });

  it('利用者の環境の秘密と RUSTUP_HOME は渡らず、アプリが決めた値だけが渡る', () => {
    for (const name of ['GH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'])
      expect(env.some((entry) => entry.startsWith(`${name}=`))).toBe(false);
    expect(env.filter((entry) => entry.toUpperCase().startsWith('RUSTUP_HOME='))).toEqual([
      'RUSTUP_HOME=C:\\Users\\me\\.rustup',
    ]);
    expect(env).toContain(`CARGO_HOME=${join(work, '.cargo-home')}`);
    expect(env).toContain(`USERPROFILE=${home}`);
  });

  it('プロキシの URL が 127.0.0.1 の IP でなければ組み立てない', () => {
    for (const bad of ['http://localhost:50123', 'http://0.0.0.0:50123', 'http://127.0.0.1', 'https://127.0.0.1:1'])
      expect(() => containerConfig({ ...scope, network: { mode: 'proxy', proxyUrl: bad } }, 'cmd', {}, 1000)).toThrow();
    expect(proxyEnv(proxyUrl)).toEqual({
      HTTPS_PROXY: proxyUrl,
      HTTP_PROXY: proxyUrl,
      https_proxy: proxyUrl,
      http_proxy: proxyUrl,
    });
  });
});

describe('devToolPaths', () => {
  const profile = join(root, 'Users', 'me');
  it('toolchain は利用者のもの、CARGO_HOME は作業場所の中、資格情報は利用者の cargo の2つ', () => {
    const paths = devToolPaths({ USERPROFILE: profile }, work);
    expect(paths.rustupHome).toBe(join(profile, '.rustup'));
    expect(paths.cargoHome).toBe(join(work, '.cargo-home'));
    expect(paths.cargoCredentials).toEqual([
      join(profile, '.cargo', 'credentials.toml'),
      join(profile, '.cargo', 'credentials'),
    ]);
  });

  it('ランナーの環境に RUSTUP_HOME・CARGO_HOME があればそれを使う（大文字小文字は問わない）', () => {
    const rustupHome = join(root, 'rustup');
    const cargoHome = join(root, 'cargo');
    const paths = devToolPaths({ UserProfile: profile, rustup_home: rustupHome, CARGO_HOME: cargoHome }, work);
    expect(paths.rustupHome).toBe(rustupHome);
    expect(paths.cargoCredentials[0]).toBe(join(cargoHome, 'credentials.toml'));
    expect(paths.cargoHome).toBe(join(work, '.cargo-home'));
  });
});
