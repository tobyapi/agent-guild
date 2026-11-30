// runCodex が利用枠（Cyber のアクセスプログラム）を、Codex SDK のターンのオプション（cyberAccessProgram）で渡すこと
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runContext, runRequest } from '../run.test-support.ts';

const mock = vi.hoisted(() => ({ turn: vi.fn() }));
vi.mock('../command-sandbox.ts', () => ({ prepareCommandSandbox: () => Promise.resolve(true) }));
vi.mock('../auth-mode.ts', () => ({ codexAuthEnvironment: (env: unknown) => Promise.resolve(env) }));
vi.mock('./executable.ts', () => ({
  findCodex: () => ({ path: 'codex', pathDirs: [] }),
  codexNotFound: () => 'missing',
}));
vi.mock('./skills.ts', () => ({ installCodexSkills: () => Promise.resolve() }));
vi.mock('@openai/codex-sdk', () => ({
  Codex: class {
    startThread() {
      return {
        runStreamed: (_input: unknown, options: unknown) => {
          mock.turn(options);
          return { events: [] };
        },
      };
    }
  },
}));
import { runCodex, type CodexProvider } from '../codex-runtime.ts';

const provider: CodexProvider = {
  label: 'fixture',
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
});
