import { afterEach, expect, it, vi } from 'vitest';

vi.mock('./claude/mac-cli.ts', () => ({ requireMacCli: () => Promise.resolve(), MAC_CLI_REQUIREMENT: 'version' }));
vi.mock('./claude/executable.ts', () => ({ findClaude: () => ({ path: 'claude' }), claudeNotFound: () => 'missing' }));
vi.mock('./codex-runtime/executable.ts', () => ({
  findCodex: () => ({ path: 'codex' }),
  codexNotFound: () => 'missing',
}));
vi.mock('./environment.ts', () => ({ definedEnv: () => false, fileExists: vi.fn(() => Promise.resolve(false)) }));
vi.mock('./claude/login.ts', () => ({ CAN_LOGIN: false, claudeLoginStatus: () => Promise.resolve(false) }));
vi.mock('./codex/login.ts', () => ({ CAN_LOGIN: true, hasCodexLogin: vi.fn(() => Promise.resolve(false)) }));
vi.mock('./codex-runtime/macos-config.ts', () => ({ macCliAvailable: () => Promise.resolve(true) }));
vi.mock('../credentials/store.ts', () => ({
  apiKeyEnvironment: vi.fn((_backend: string, envVar: string) =>
    Promise.resolve(process.env[envVar] ? { [envVar]: process.env[envVar] } : {}),
  ),
}));

import { fileExists } from './environment.ts';
import { hasCodexLogin } from './codex/login.ts';
import { setBackendAuthMode } from './auth-mode.ts';
import { probeClaude } from './claude/probe.ts';
import { probeCodex } from './codex/probe.ts';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  setBackendAuthMode('claude', 'desktop');
  setBackendAuthMode('codex', 'desktop');
});

it('API mode reports needs_auth without a key and ready when the key is present', async () => {
  vi.stubEnv('OPENAI_API_KEY', '');
  vi.stubEnv('ANTHROPIC_API_KEY', '');
  setBackendAuthMode('claude', 'api');
  setBackendAuthMode('codex', 'api');
  for (const probe of [probeClaude, probeCodex]) {
    const result = await probe();
    expect(result.status).toBe('needs_auth');
    expect(result.statusMessage).toContain('API');
    expect(result.statusMessage).not.toContain('login');
  }
  process.env.ANTHROPIC_API_KEY = 'test-key';
  process.env.OPENAI_API_KEY = 'test-key';
  expect((await probeClaude()).status).toBe('ready');
  expect((await probeCodex()).status).toBe('ready');
});

it('reports a keychain-only login separately from a usable file login', async () => {
  vi.stubEnv('CODEX_API_KEY', '');
  vi.mocked(fileExists).mockResolvedValueOnce(false);
  vi.mocked(hasCodexLogin).mockResolvedValueOnce(true);
  const keychain = await probeCodex();
  expect(keychain.status).toBe('needs_auth');
  expect(keychain.statusMessage).toContain('API');

  vi.mocked(fileExists).mockResolvedValueOnce(true);
  vi.mocked(hasCodexLogin).mockResolvedValueOnce(true);
  expect((await probeCodex()).status).toBe('ready');
  expect(hasCodexLogin).toHaveBeenLastCalledWith({ path: 'codex' }, true);
});
