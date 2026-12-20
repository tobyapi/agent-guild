// runCodex が利用枠（Cyber のアクセスプログラム）を、Codex SDK のターンのオプション（cyberAccessProgram）で渡すこと
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pretendPlatform, runContext, runRequest } from '../run.test-support.ts';

pretendPlatform('linux');

const mock = vi.hoisted(() => ({ turn: vi.fn(), codexHome: vi.fn(), apiKey: vi.fn() }));
vi.mock('../auth-mode.ts', () => ({ codexAuthEnvironment: (env: unknown) => Promise.resolve(env) }));
vi.mock('./executable.ts', () => ({
  findCodex: () => ({ path: 'codex', pathDirs: [] }),
  codexNotFound: () => 'missing',
}));
vi.mock('./skills.ts', () => ({ installCodexSkills: () => Promise.resolve() }));
vi.mock('@openai/codex-sdk', () => ({
  Codex: class {
    private readonly env: Record<string, string>;
    constructor(options: { env: Record<string, string>; apiKey?: string }) {
      mock.apiKey(options.apiKey);
      this.env = options.env;
    }
    startThread() {
      return {
        runStreamed: async (_input: unknown, options: unknown) => {
          mock.turn(options);
          await mock.codexHome(this.env.CODEX_HOME);
          return { events: [] };
        },
      };
    }
  },
}));
import { runCodex, type CodexProvider } from '../codex-runtime.ts';

const provider: CodexProvider = {
  label: 'fixture',
  home: 'provider',
  config: {},
  env: {},
  catalog: {
    defaultModel: 'gpt-6-sol',
    models: [
      {
        id: 'gpt-6-sol',
        label: 'GPT-6 Sol',
        description: '',
        efforts: [],
        defaultEffort: null,
        accessPrograms: ['standard', 'daybreak_blue'],
      },
    ],
  },
  failure: (detail) => new Error(detail) as ReturnType<CodexProvider['failure']>,
};

beforeEach(() => vi.clearAllMocks());

it('Codex の API 方式では選択したキーを SDK に渡し、CLI のログインを引き継がない', async () => {
  mock.codexHome.mockImplementationOnce(async (home: string) => {
    expect(await readdir(home)).not.toContain('auth.json');
  });
  await runCodex({ ...runRequest('codex'), model: 'gpt-6-sol' }, runContext(), {
    ...provider,
    home: 'per-run',
    env: { OPENAI_API_KEY: 'synthetic-key' },
  });
  expect(mock.apiKey).toHaveBeenCalledExactlyOnceWith('synthetic-key');
});

describe('runCodex の利用枠', () => {
  it('Daybreak Blue 枠を選んでいれば、ターンに cyberAccessProgram を渡す', async () => {
    const request = { ...runRequest('codex'), model: 'gpt-6-sol', options: { accessProgram: 'daybreak_blue' } };
    await runCodex(request, runContext(), provider);
    expect(mock.turn).toHaveBeenCalledWith(expect.objectContaining({ cyberAccessProgram: 'daybreak_blue' }));
  });

  it('選んでいなければ cyberAccessProgram を渡さない（サーバーの既定）', async () => {
    await runCodex({ ...runRequest('codex'), model: 'gpt-6-sol' }, runContext(), provider);
    expect(mock.turn.mock.calls[0]?.[0]).not.toHaveProperty('cyberAccessProgram');
  });

  it('利用者の設定を隔離する実行（per-run）でも利用枠を渡し、Codex には auth.json だけの一時 CODEX_HOME を見せて、終わったら消す', async () => {
    const root = await mkdtemp(join(tmpdir(), 'agent-guild-access-home-'));
    const ambient = join(root, 'ambient');
    await mkdir(join(ambient, 'plugins', 'ambient'), { recursive: true });
    await writeFile(join(ambient, 'auth.json'), JSON.stringify({ tokens: { account_id: 'a', refresh_token: 'r' } }));
    await writeFile(
      join(ambient, 'config.toml'),
      '[mcp_servers.ambient]\ncommand = "connector"\n[apps.ambient]\nenabled = true\n[plugins.ambient]\nenabled = true\n',
    );
    let seenHome = '';
    mock.codexHome.mockImplementation(async (home: string) => {
      seenHome = home;
      expect(await readdir(home)).toEqual(['auth.json']);
    });
    try {
      const request = { ...runRequest('codex'), model: 'gpt-6-sol', options: { accessProgram: 'daybreak_blue' } };
      await runCodex(request, runContext(), { ...provider, home: 'per-run', env: { CODEX_HOME: ambient } });
      expect(mock.turn).toHaveBeenCalledWith(expect.objectContaining({ cyberAccessProgram: 'daybreak_blue' }));
      expect(mock.apiKey).toHaveBeenCalledExactlyOnceWith(undefined);
      expect(seenHome).not.toBe('');
      expect(seenHome).not.toBe(ambient);
      expect(existsSync(seenHome)).toBe(false);
      expect((await readdir(ambient)).sort()).toEqual(['auth.json', 'config.toml', 'plugins']);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
