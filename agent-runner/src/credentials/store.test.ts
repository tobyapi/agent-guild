import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiKeyEnvironment, credentialStore, manageApiKey, resetCredentialStoreForTests } from './store.ts';

const { spawn, saved, requests, control } = vi.hoisted(() => ({
  spawn: vi.fn(),
  saved: new Map<string, string>(),
  requests: [] as Record<string, string>[],
  control: { fail: false },
}));
vi.mock('node:child_process', () => ({ spawn }));

beforeEach(() => {
  resetCredentialStoreForTests();
  vi.stubGlobal(
    'process',
    Object.defineProperty(Object.create(process) as NodeJS.Process, 'platform', { value: 'win32' }),
  );
  saved.clear();
  requests.length = 0;
  control.fail = false;
  spawn.mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill: vi.fn(),
      stdin: new Writable({
        write(chunk, _encoding, callback) {
          const request = JSON.parse(String(chunk)) as { backend: string; action: string; key: string };
          requests.push(request);
          queueMicrotask(() => {
            if (!control.fail) {
              if (request.action === 'set') saved.set(request.backend, request.key);
              if (request.action === 'delete') saved.delete(request.backend);
              child.stdout.write(
                JSON.stringify(request.action === 'get' ? (saved.get(request.backend) ?? null) : null),
              );
            } else child.stderr.write(`sensitive error: ${request.key ?? 'hidden'}`);
            child.emit('close', control.fail ? 1 : 0);
          });
          callback();
        },
      }),
    });
    return child;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('OS credential settings', () => {
  it('shares only overlapping reads of the same backend', async () => {
    saved.set('grok', 'one');
    const reads = Array.from({ length: 5 }, () => credentialStore('grok', 'get'));
    expect(await Promise.all(reads)).toEqual(Array(5).fill('one'));
    expect(spawn).toHaveBeenCalledTimes(1);
    saved.set('grok', 'two');
    expect(await credentialStore('grok', 'get')).toBe('two');
    expect(spawn).toHaveBeenCalledTimes(2);
  });
  it('keeps simultaneous backend reads independent', async () => {
    saved.set('muse', 'other');
    const reads = ['grok', 'muse', 'grok', 'muse'].map((backend) => credentialStore(backend, 'get'));
    expect(await Promise.all(reads)).toEqual([null, 'other', null, 'other']);
    expect(spawn).toHaveBeenCalledTimes(2);
  });
  it('shares one failure and retries the next read', async () => {
    control.fail = true;
    const reads = Array.from({ length: 3 }, () => credentialStore('grok', 'get'));
    const results = await Promise.allSettled(reads);
    expect(spawn).toHaveBeenCalledTimes(1);
    const [first] = results;
    if (first?.status !== 'rejected') throw new Error('expected a failed read');
    for (const result of results) {
      expect(result.status).toBe('rejected');
      if (result.status === 'rejected') expect(result.reason).toBe(first.reason);
    }
    control.fail = false;
    expect(await credentialStore('grok', 'get')).toBeNull();
    expect(spawn).toHaveBeenCalledTimes(2);
  });
  it.each(['set', 'delete'] as const)(
    'queues a new read after %s even while the first read is pending',
    async (action) => {
      saved.set('grok', 'old');
      const before = credentialStore('grok', 'get');
      const change = credentialStore('grok', action, action === 'set' ? 'new' : undefined);
      const after = credentialStore('grok', 'get');
      expect(await before).toBe('old');
      // 古い読み取りの完了処理が、新しい読み取りの登録を消していないことも確認する。
      const joined = credentialStore('grok', 'get');
      await change;
      const expected = action === 'set' ? 'new' : null;
      expect(await Promise.all([after, joined])).toEqual([expected, expected]);
      expect(requests.map((request) => request.action)).toEqual(['get', action, 'get']);
    },
  );
  it('always issues a fresh read for each explicit status check', async () => {
    saved.set('grok', 'dummy');
    const get = credentialStore('grok', 'get');
    const status = () => manageApiKey('grok', 'XAI_API_KEY', 'status');
    const result = '{"source":"saved","supported":true}';
    expect(await Promise.all([get, status(), status()])).toEqual(['dummy', result, result]);
    expect(spawn).toHaveBeenCalledTimes(3);
  });
  it('isolates DeepSeek/Gemini save/update/delete, restores only their declared environment and strips helper secrets', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'deepseek-env');
    vi.stubEnv('GEMINI_API_KEY', 'gemini-env');
    vi.stubEnv('GOOGLE_API_KEY', 'ignored-alias');
    vi.stubEnv('OPENAI_API_KEY', 'unrelated-key');
    await manageApiKey('deepseek', 'DEEPSEEK_API_KEY', 'set', 'deepseek-saved');
    await manageApiKey('gemini', 'GEMINI_API_KEY', 'set', 'gemini-saved');
    await manageApiKey('deepseek', 'DEEPSEEK_API_KEY', 'set', 'deepseek-new');
    expect((await apiKeyEnvironment('deepseek', 'DEEPSEEK_API_KEY')).DEEPSEEK_API_KEY).toBe('deepseek-new');
    expect((await apiKeyEnvironment('gemini', 'GEMINI_API_KEY')).GEMINI_API_KEY).toBe('gemini-saved');
    expect(await manageApiKey('deepseek', 'DEEPSEEK_API_KEY', 'delete')).toContain('environment');
    expect((await apiKeyEnvironment('deepseek', 'DEEPSEEK_API_KEY')).DEEPSEEK_API_KEY).toBe('deepseek-env');
    expect((await apiKeyEnvironment('gemini', 'GEMINI_API_KEY')).GEMINI_API_KEY).toBe('gemini-saved');
    for (const call of spawn.mock.calls) {
      const options = call[2] as { env: Record<string, string> };
      for (const name of ['DEEPSEEK_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'OPENAI_API_KEY'])
        expect(options.env).not.toHaveProperty(name);
    }
  });
  it('saves, replaces and deletes independently; status never returns a key', async () => {
    vi.stubEnv('XAI_API_KEY', 'environment-grok');
    await manageApiKey('grok', 'XAI_API_KEY', 'set', 'first-grok');
    await manageApiKey('muse', 'MODEL_API_KEY', 'set', 'saved-muse');
    expect(await apiKeyEnvironment('grok', 'XAI_API_KEY')).toHaveProperty('XAI_API_KEY', 'first-grok');
    expect(await manageApiKey('grok', 'XAI_API_KEY', 'set', 'replacement')).toBe('{"source":"saved","supported":true}');
    expect(await apiKeyEnvironment('grok', 'XAI_API_KEY')).toHaveProperty('XAI_API_KEY', 'replacement');
    expect(await manageApiKey('grok', 'XAI_API_KEY', 'delete')).toBe('{"source":"environment","supported":true}');
    expect(await apiKeyEnvironment('grok', 'XAI_API_KEY')).toHaveProperty('XAI_API_KEY', 'environment-grok');
    expect(await apiKeyEnvironment('muse', 'MODEL_API_KEY')).toHaveProperty('MODEL_API_KEY', 'saved-muse');
    await manageApiKey('muse', 'MODEL_API_KEY', 'delete');
    await manageApiKey('muse', 'MODEL_API_KEY', 'delete');
    vi.stubEnv('MODEL_API_KEY', '');
    expect(await manageApiKey('muse', 'MODEL_API_KEY', 'status')).toContain('"source":"unset"');
  });
  it('passes secrets via stdin, with a fixed executable and fixed script arguments', async () => {
    const key = 'dummy-$(must-not-run)-`literal`';
    await manageApiKey('grok', 'XAI_API_KEY', 'set', key);
    expect(JSON.stringify(spawn.mock.calls)).not.toContain(key);
    expect(requests[0]).toEqual({ backend: 'grok', action: 'set', key });
    expect(spawn.mock.calls[0]?.[2]).toMatchObject({ windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  });
  it('does not expose helper failures or fall back when the store is inaccessible', async () => {
    control.fail = true;
    vi.stubEnv('XAI_API_KEY', 'environment-grok');
    await expect(manageApiKey('grok', 'XAI_API_KEY', 'set', 'private-dummy')).rejects.not.toThrow('private-dummy');
    await expect(apiKeyEnvironment('grok', 'XAI_API_KEY')).rejects.toThrow('資格情報');
    control.fail = false;
    expect(await manageApiKey('grok', 'XAI_API_KEY', 'status')).toContain('environment');
  });
  it('serializes operations on each backend, including reads after updates', async () => {
    const first = credentialStore('grok', 'set', 'first');
    const second = credentialStore('grok', 'set', 'second');
    const read = credentialStore('grok', 'get');
    await Promise.all([first, second]);
    expect(await read).toBe('second');
    expect(requests.map((request) => request.action)).toEqual(['set', 'set', 'get']);
  });
  it('rejects invalid keys without starting the credential helper', async () => {
    for (const key of ['', '  ', 'line\nbreak', 'nul\0byte', 'x'.repeat(2561)]) {
      await expect(manageApiKey('muse', 'MODEL_API_KEY', 'set', key)).rejects.toThrow('APIキー');
    }
    expect(spawn).not.toHaveBeenCalled();
  });
  it('retains environment auth on other OSes and refuses insecure persistence', async () => {
    vi.stubGlobal(
      'process',
      Object.defineProperty(Object.create(process) as NodeJS.Process, 'platform', { value: 'linux' }),
    );
    expect(await apiKeyEnvironment('muse', 'MODEL_API_KEY', { MODEL_API_KEY: 'env-muse' })).toHaveProperty(
      'MODEL_API_KEY',
      'env-muse',
    );
    expect(await manageApiKey('muse', 'MODEL_API_KEY', 'status')).toContain('"supported":false');
    await expect(manageApiKey('muse', 'MODEL_API_KEY', 'set', 'dummy')).rejects.toThrow('Windows');
    expect(spawn).not.toHaveBeenCalled();
  });
});
