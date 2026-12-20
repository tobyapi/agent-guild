import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../credentials/store.ts', () => ({
  apiKeyEnvironment: vi.fn((_backend: string, envVar: string, env: NodeJS.ProcessEnv = process.env) =>
    Promise.resolve({ ...env, [envVar]: 'saved-api-key' }),
  ),
}));

import { apiKeyEnvironment } from '../credentials/store.ts';
import {
  backendAuthMode,
  initializeAuthModes,
  claudeAuthEnvironment,
  codexAuthEnvironment,
  setBackendAuthMode,
} from './auth-mode.ts';

describe('backend authentication mode', () => {
  afterEach(() => {
    setBackendAuthMode('claude', 'desktop');
    setBackendAuthMode('codex', 'desktop');
    vi.unstubAllEnvs();
  });

  it('restores supported modes before the first probe and ignores malformed settings', () => {
    initializeAuthModes('invalid');
    initializeAuthModes('{"codex":"api","claude":"wrong","other":"api"}');
    expect(backendAuthMode('codex')).toBe('api');
    expect(backendAuthMode('claude')).toBe('desktop');
    expect(backendAuthMode('other')).toBe('desktop');
  });

  it('defaults to desktop and excludes provider API keys from child environments', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'inherited-claude-key');
    vi.stubEnv('OPENAI_API_KEY', 'inherited-openai-key');

    expect(backendAuthMode('claude')).toBe('desktop');
    expect(backendAuthMode('codex')).toBe('desktop');
    expect(await claudeAuthEnvironment(process.env)).not.toHaveProperty('ANTHROPIC_API_KEY');
    expect(await codexAuthEnvironment(process.env)).not.toHaveProperty('OPENAI_API_KEY');
  });

  it('uses the credential store API key in API mode', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'inherited-claude-key');
    vi.stubEnv('OPENAI_API_KEY', 'inherited-openai-key');
    setBackendAuthMode('claude', 'api');
    setBackendAuthMode('codex', 'api');

    expect(await claudeAuthEnvironment(process.env)).toHaveProperty('ANTHROPIC_API_KEY', 'saved-api-key');
    expect(await codexAuthEnvironment(process.env)).toHaveProperty('OPENAI_API_KEY', 'saved-api-key');
  });

  it('resolves Claude API credentials only against the sanitized SDK environment', async () => {
    vi.stubEnv('UNRELATED_SERVICE_TOKEN', 'host-only-secret');
    setBackendAuthMode('claude', 'api');
    const sanitized = {
      PATH: '/bin',
      CLAUDE_AGENT_SDK_CLIENT_APP: 'agent-guild',
      CLAUDE_CODE_USE_BEDROCK: '1',
      AWS_SECRET_ACCESS_KEY: 'selected-provider-secret',
    };

    const result = await claudeAuthEnvironment(sanitized);

    expect(apiKeyEnvironment).toHaveBeenCalledWith('claude', 'ANTHROPIC_API_KEY', sanitized);
    expect(result).toEqual({ ...sanitized, ANTHROPIC_API_KEY: 'saved-api-key' });
    expect(result).not.toHaveProperty('UNRELATED_SERVICE_TOKEN');
  });
});
