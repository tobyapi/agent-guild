// Mac の Codex の経路（案C）: コマンドを許した Codex だけが Windows・Linux と同じ SDK 経路で動き、
// Muse とコマンドを許していないリクエストは app-server 経路（runMacChat。読み取り専用）で動く。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CodexOptions } from '@openai/codex-sdk';
import type { Permissions } from '../../protocol.ts';
import { runContext, runRequest } from '../run.test-support.ts';

const mock = vi.hoisted(() => ({
  construct: vi.fn<(options: CodexOptions) => void>(),
  start: vi.fn(),
  mac: vi.fn(() => Promise.resolve('mac chat')),
}));
vi.mock('../auth-mode.ts', () => ({ codexAuthEnvironment: (env: unknown) => Promise.resolve(env) }));
vi.mock('./executable.ts', () => ({
  findCodex: () => ({ path: 'codex', pathDirs: [] }),
  codexNotFound: () => 'missing',
}));
vi.mock('./skills.ts', () => ({ installCodexSkills: () => Promise.resolve() }));
vi.mock('./macos-chat.ts', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  runMacChat: mock.mac,
}));
vi.mock('@openai/codex-sdk', () => ({
  Codex: class {
    constructor(options: CodexOptions) {
      mock.construct(options);
    }
    startThread(options: unknown) {
      mock.start(options);
      return {
        runStreamed: () => ({ events: [] }),
      };
    }
  },
}));
import { runCodex, usesMacChat, type CodexProvider } from '../codex-runtime.ts';

const provider: CodexProvider = {
  label: 'fixture',
  home: 'provider',
  config: {},
  env: {},
  catalog: { models: [], defaultModel: '' },
  failure: (detail) => new Error(detail) as ReturnType<CodexProvider['failure']>,
};

/** runRequest の既定（読み取り・書き込み・コマンド・スキル） */
const WITH_COMMANDS: Permissions = runRequest('codex').permissions;
const READ_ONLY: Permissions = { ...WITH_COMMANDS, writeFiles: false, runCommands: false };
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
const run = (backend: string, permissions: Permissions) =>
  runCodex({ ...runRequest(backend), permissions }, runContext(), provider);

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(process, 'platform', 'get').mockReturnValue('darwin');
});
afterEach(() => vi.restoreAllMocks());

describe('usesMacChat', () => {
  it('Mac でコマンドか書き込みを許した Codex だけ SDK 経路。Muse とほかの OS は従来どおり', () => {
    const request = (backend: string, permissions: Permissions) => ({ ...runRequest(backend), permissions });
    expect(usesMacChat(request('codex', WITH_COMMANDS), 'darwin')).toBe(false);
    expect(usesMacChat(request('codex', { ...READ_ONLY, runCommands: true }), 'darwin')).toBe(false);
    expect(usesMacChat(request('codex', { ...READ_ONLY, writeFiles: true }), 'darwin')).toBe(false);
    expect(usesMacChat(request('codex', READ_ONLY), 'darwin')).toBe(true);
    expect(usesMacChat(request('muse', WITH_COMMANDS), 'darwin')).toBe(true);
    expect(usesMacChat(request('muse', READ_ONLY), 'darwin')).toBe(true);
    for (const platform of ['win32', 'linux'] as const) {
      expect(usesMacChat(request('codex', READ_ONLY), platform)).toBe(false);
      expect(usesMacChat(request('muse', READ_ONLY), platform)).toBe(false);
    }
  });
});

describe('Mac の Codex の経路（runCodex）', () => {
  it('コマンドを許していない Codex は app-server 経路で動き、SDK を起動しない', async () => {
    await expect(run('codex', READ_ONLY)).resolves.toBe('mac chat');
    expect(mock.mac).toHaveBeenCalledOnce();
    expect(mock.construct).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'コマンドを許した Codex は SDK 経路（workspace-write・確認なし・通信は Web 閲覧 %s のとおり。認証はファイル）',
    async (webFetch) => {
      await run('codex', { ...WITH_COMMANDS, webFetch });
      expect(mock.mac).not.toHaveBeenCalled();
      const config = mock.construct.mock.calls[0]?.[0].config;
      expect(config).toHaveProperty('cli_auth_credentials_store', 'file');
      expect(config).not.toHaveProperty('windows');
      expect(mock.start).toHaveBeenCalledWith(
        expect.objectContaining({
          sandboxMode: 'workspace-write',
          approvalPolicy: 'never',
          networkAccessEnabled: webFetch,
        }),
      );
    },
  );

  it('Mac では作業場所の外への書き込み（danger-full-access）を出さない。渡っていれば起動前に拒否する', async () => {
    await expect(run('codex', ALL)).rejects.toMatchObject({ code: 'unsupported_permission' });
    expect(mock.construct).not.toHaveBeenCalled();
    expect(mock.start).not.toHaveBeenCalled();
    expect(mock.mac).not.toHaveBeenCalled();
  });

  it('外への書き込みを除いたすべての許可は workspace-write（作業者の初期値で sandbox を外さない）', async () => {
    await run('codex', { ...ALL, writeAnywhere: false });
    expect(mock.start).toHaveBeenCalledWith(
      expect.objectContaining({ sandboxMode: 'workspace-write', networkAccessEnabled: true }),
    );
  });

  it('SDK 経路の失敗は、権限を広げたり app-server 経路に切り替えたりせずにそのまま返す', async () => {
    mock.start.mockImplementationOnce(() => {
      throw new Error('sandbox unavailable');
    });
    await expect(run('codex', WITH_COMMANDS)).rejects.toThrow('sandbox unavailable');
    expect(mock.start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ sandboxMode: 'workspace-write' }));
    expect(mock.mac).not.toHaveBeenCalled();
  });

  it('SDK 経路に進む Mac でも、守れない組み合わせは起動前に拒否する（スキルなし・読み取りなし・コマンドなしの書き込み）', async () => {
    for (const permissions of [
      { ...WITH_COMMANDS, skills: false },
      { ...WITH_COMMANDS, readFiles: false },
      { ...ALL, webFetch: false },
    ]) {
      await expect(run('codex', permissions)).rejects.toMatchObject({ code: 'unsupported_permission' });
    }
    expect(mock.construct).not.toHaveBeenCalled();
    expect(mock.mac).not.toHaveBeenCalled();
  });

  it('書き込みだけ（コマンドなし）は SDK 経路の規則で拒否する（読み取り専用の経路に書き込みを持ち込まない）', async () => {
    await expect(run('codex', { ...READ_ONLY, writeFiles: true })).rejects.toMatchObject({
      code: 'unsupported_permission',
    });
    expect(mock.mac).not.toHaveBeenCalled();
    expect(mock.construct).not.toHaveBeenCalled();
  });
});

describe('Mac の Muse は常に app-server 経路（読み取り専用）', () => {
  it('コマンドなしなら app-server 経路で動く', async () => {
    await expect(run('muse', READ_ONLY)).resolves.toBe('mac chat');
    expect(mock.construct).not.toHaveBeenCalled();
  });

  it('コマンドや書き込みが渡っても SDK 経路には進まず、拒否する', async () => {
    for (const permissions of [WITH_COMMANDS, ALL, { ...READ_ONLY, runCommands: true }]) {
      await expect(run('muse', permissions)).rejects.toMatchObject({ code: 'unsupported_permission' });
    }
    expect(mock.mac).not.toHaveBeenCalled();
    expect(mock.construct).not.toHaveBeenCalled();
  });
});
