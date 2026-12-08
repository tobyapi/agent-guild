import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { ollamaAdapter } from '../ollama.ts';
import { pretendMacOS, runContext, runRequest } from '../run.test-support.ts';
import { localHttp } from './http.ts';

vi.mock('./http.ts', () => ({ localHttp: vi.fn() }));
pretendMacOS();
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.mocked(localHttp).mockReset();
});

it.each(['native', 'json'])('returns a default Ollama search result through an Ollama %s turn', async (mode) => {
  const root = await mkdtemp(join(tmpdir(), 'ollama-search-'));
  try {
    const request = runRequest('ollama');
    request.permissions = {
      ...request.permissions,
      readFiles: false,
      writeFiles: false,
      runCommands: false,
      skills: false,
      webSearch: true,
    };
    request.workspace = join(root, 'work');
    request.stateDir = join(root, 'state');
    request.readableDirs = [];
    await mkdir(request.workspace);
    request.options = { enableTools: true };
    vi.stubEnv('OLLAMA_API_KEY', 'test-search-key');
    const search = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json({ results: [{ title: 'fixture', url: 'https://example.org/', content: 'search excerpt' }] }),
      );
    vi.stubGlobal('fetch', search);
    let turn = 0;
    const mock = vi.mocked(localHttp);
    mock.mockImplementation((path) => {
      const capabilities = mode === 'native' ? ['completion', 'tools'] : ['completion', 'thinking'];
      const first =
        mode === 'native'
          ? { tool_calls: [{ function: { name: 'search_web', arguments: { query: 'fixture' } } }] }
          : { content: JSON.stringify({ action: 'search_web', query: 'fixture' }) };
      const final = { content: mode === 'native' ? 'complete' : '{"action":"final","text":"complete"}' };
      const data =
        path === '/api/tags'
          ? { models: [{ model: 'fixture:1b', capabilities }] }
          : path === '/api/show'
            ? { capabilities }
            : { message: ++turn === 1 ? first : final };
      return Promise.resolve({ status: 200, text: JSON.stringify(data) });
    });
    expect(await ollamaAdapter.run(request, runContext())).toBe('complete');
    expect(search).toHaveBeenCalledTimes(1);
    expect(mock.mock.calls.filter(([path]) => path === '/api/chat').at(-1)?.[2]).toContain('search excerpt');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
