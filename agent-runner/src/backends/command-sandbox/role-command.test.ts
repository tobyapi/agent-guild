// 役割の範囲でコマンドを動かすときの、信頼モード（commandNetwork）の判定と範囲。隔離とプロキシは差し替えて確かめる。
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import cases from '../../../../contracts/behavior/role-permissions.json' with { type: 'json' };
import type { Permissions } from '../../protocol.ts';
import { pretendPlatform, runRequest } from '../run.test-support.ts';
import type { CommandScope } from './policy.ts';

const sandbox = vi.hoisted(() => ({ scopes: [] as CommandScope[], fail: false }));
const proxy = vi.hoisted(() => ({ started: 0, closed: 0 }));

vi.mock('../command-sandbox.ts', () => ({
  commandSandboxReady: () => true,
  runInSandbox: (scope: CommandScope) => {
    sandbox.scopes.push(scope);
    return sandbox.fail ? Promise.reject(new Error('boom')) : Promise.resolve('exit=0\n');
  },
}));
vi.mock('./egress-proxy.ts', () => ({
  startEgressProxy: () => {
    proxy.started += 1;
    return Promise.resolve({
      port: 50123,
      url: 'http://127.0.0.1:50123',
      close: () => {
        proxy.closed += 1;
        return Promise.resolve();
      },
    });
  },
}));

const { commandNetworkMode, runRoleCommand } = await import('./role-command.ts');

pretendPlatform('win32');

const ALL: Permissions = {
  webSearch: true,
  webFetch: true,
  readFiles: true,
  readAnywhere: true,
  writeFiles: true,
  writeAnywhere: true,
  runCommands: true,
  skills: true,
};
const role = (name: string): Permissions => cases.find((row) => row.name === `${name} / claude`)!.permissions;
/** Claude に届く役割ごとの権限（contracts の役割表）。none は役割なし（参照とスキルだけ） */
const ROLES: Record<string, Permissions> = {
  worker: role('作業者'),
  expert: role('専門家'),
  ideator: role('発案者'),
  manager: role('マネージャー'),
  none: { ...ALL, webSearch: false, webFetch: false, readAnywhere: false, writeFiles: false, writeAnywhere: false },
};

describe('commandNetworkMode', () => {
  it('作業者の組で dev のときだけ dev', () => {
    expect(commandNetworkMode({ permissions: ROLES.worker!, options: { commandNetwork: 'dev' } })).toBe('dev');
  });

  it.each(['expert', 'ideator', 'manager', 'none'])('%s は dev が保存されていても off', (role) => {
    expect(commandNetworkMode({ permissions: ROLES[role]!, options: { commandNetwork: 'dev' } })).toBe('off');
  });

  it('作業者でも、未設定・off・知らない値は off。権限が1つ欠けても off', () => {
    for (const options of [{}, { commandNetwork: 'off' }, { commandNetwork: 'all' }, { commandNetwork: true }])
      expect(commandNetworkMode({ permissions: ROLES.worker!, options })).toBe('off');
    for (const key of ['readFiles', 'writeFiles', 'writeAnywhere', 'webFetch', 'webSearch', 'runCommands'] as const)
      expect(commandNetworkMode({ permissions: { ...ALL, [key]: false }, options: { commandNetwork: 'dev' } })).toBe(
        'off',
      );
  });
});

describe('runRoleCommand の範囲', () => {
  let root: string;
  let fakeProfile: string;
  const signal = new AbortController().signal;
  const request = (permissions: Permissions, options: Record<string, unknown>) => ({
    ...runRequest('claude'),
    workspace: join(root, 'work'),
    stateDir: join(root, 'state'),
    permissions,
    options,
  });
  const run = (permissions: Permissions, options: Record<string, unknown>, allowNetwork?: boolean) =>
    runRoleCommand(request(permissions, options), 'git ls-remote', {
      signal,
      timeoutMs: 1000,
      outputLimit: 1024,
      allowNetwork,
    });

  beforeAll(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'guild-role-command-')));
    fakeProfile = join(root, 'profile');
    for (const dir of ['work', 'state', join('profile', '.rustup'), join('profile', '.cargo', 'bin')])
      await mkdir(join(root, dir), { recursive: true });
    await writeFile(join(fakeProfile, '.cargo', 'credentials.toml'), '[registry]\ntoken = "fake"\n');
    vi.stubEnv('USERPROFILE', fakeProfile);
    vi.stubEnv('RUSTUP_HOME', '');
    vi.stubEnv('CARGO_HOME', '');
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    await rm(root, { recursive: true, force: true });
  });
  beforeEach(() => {
    sandbox.scopes.length = 0;
    proxy.started = 0;
    proxy.closed = 0;
  });

  it('作業者 + dev: プロキシを起動して通し、.rustup は読み取りだけ、CARGO_HOME は作業場所、資格情報は名前も隠す', async () => {
    await run(ROLES.worker!, { commandNetwork: 'dev' }, true);
    const scope = sandbox.scopes[0]!;
    const work = await realpath(join(root, 'work'));
    expect(scope.network).toEqual({ mode: 'proxy', proxyUrl: 'http://127.0.0.1:50123' });
    expect(scope.readable).toContain(await realpath(join(fakeProfile, '.rustup')));
    expect(scope.readable.some((dir) => dir.endsWith('.cargo'))).toBe(false);
    expect(scope.writable).toEqual([work]);
    expect(scope.denied).toEqual([await realpath(join(fakeProfile, '.cargo', 'credentials.toml'))]);
    expect(scope.env).toEqual({
      RUSTUP_HOME: join(fakeProfile, '.rustup'),
      CARGO_HOME: join(work, '.cargo-home'),
      GIT_TERMINAL_PROMPT: '0',
      GCM_INTERACTIVE: 'never',
    });
    expect(proxy).toEqual({ started: 1, closed: 1 });
  });

  it.each(['expert', 'ideator', 'manager', 'none'])('%s + dev: 通信なし（プロキシも起動しない）', async (role) => {
    await run(ROLES[role]!, { commandNetwork: 'dev' }, true);
    expect(sandbox.scopes[0]!.network).toBeUndefined();
    expect(sandbox.scopes[0]!.env).toBeUndefined();
    expect(proxy.started).toBe(0);
  });

  it('作業者 + 既定値（未設定）: 通信なし', async () => {
    await run(ROLES.worker!, {}, true);
    expect(sandbox.scopes[0]!.network).toBeUndefined();
    expect(proxy.started).toBe(0);
  });

  it('信頼モードを提供しないバックエンド（allowNetwork なし。Ollama など）は、作業者 + dev でも通信なし', async () => {
    await run(ROLES.worker!, { commandNetwork: 'dev' });
    expect(sandbox.scopes[0]!.network).toBeUndefined();
    expect(proxy.started).toBe(0);
  });

  it('隔離の実行が失敗してもプロキシは止める', async () => {
    sandbox.fail = true;
    try {
      await expect(run(ROLES.worker!, { commandNetwork: 'dev' }, true)).rejects.toThrow('boom');
    } finally {
      sandbox.fail = false;
    }
    expect(proxy).toEqual({ started: 1, closed: 1 });
  });
});
