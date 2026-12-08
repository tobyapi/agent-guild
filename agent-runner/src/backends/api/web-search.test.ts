import search from '../../../../contracts/behavior/search-provider.json' with { type: 'json' };
import { afterEach, expect, it, vi } from 'vitest';
import { pretendMacOS, runContext, runRequest } from '../run.test-support.ts';
import { OLLAMA_SEARCH } from './search-provider.ts';
import { tools, execute } from './tools.ts';
import { createBuiltinRegistry } from '../registry.ts';
import { usableRequest } from '../types.ts';
import { toolNames, executeTool } from '../ollama/tools.ts';
import { outputFormat } from '../ollama/actions.ts';

pretendMacOS();
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const call = { id: '1', name: 'search_web', args: '{"query":"test query"}' };
function searchRequest(id: string, provider: string | undefined) {
  const request = runRequest(id);
  request.permissions.webSearch = true;
  request.options = { searchProvider: provider, enableTools: true };
  return request;
}

it.each(['muse', 'deepseek', 'gemini', 'ollama'])(
  '%s uses Ollama by default and honors the saved setting and search grant',
  async (id) => {
    const fetcher = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetcher);
    const info = createBuiltinRegistry().find(id)!.info();
    expect(info.options.find(({ key }) => key === 'searchProvider')).toMatchObject({
      default: search.option.default,
      choices: search.option.choices,
    });
    for (const { choice, grant, usable } of search.cases) {
      const req = searchRequest(id, choice ?? undefined);
      req.permissions.webSearch = grant;
      expect(usableRequest(req, info).permissions.webSearch).toBe(usable);
    }
    const list = (provider?: string) => {
      const request = usableRequest(searchRequest(id, provider), info);
      return id === 'ollama' ? toolNames(request) : tools(request).map(({ name }) => name);
    };
    for (const absent of ['Off', 'https://example.org']) expect(list(absent)).not.toContain('search_web');
    for (const choice of [undefined, OLLAMA_SEARCH, 'Brave Search']) expect(list(choice)).toContain('search_web');
    const request = searchRequest(id, undefined);
    expect(list()).not.toContain('fetch_url');
    request.permissions.webSearch = false;
    await expect(execute(request, runContext(), call)).rejects.toHaveProperty('code', 'unsupported_permission');
    expect(fetcher).not.toHaveBeenCalled();
  },
);

it.each([undefined, OLLAMA_SEARCH, 'Brave Search'])(
  'sends a single query to Ollama for saved setting %s',
  async (provider) => {
    const request = searchRequest('deepseek', provider);
    vi.stubEnv('OLLAMA_API_KEY', 'ollama-test');
    const item = { title: 'Result', url: 'https://example.org/', content: 'test snippet' };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ results: [item] }));
    vi.stubGlobal('fetch', fetcher);
    const result = await execute(request, runContext(), call);
    expect(result).toContain('test snippet');
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe('https://ollama.com/api/web_search');
    expect(init?.method).toBe('POST');
    expect(init?.redirect).toBe('error');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer ollama-test');
    if (typeof init?.body !== 'string') throw new Error('Expected JSON');
    expect(JSON.parse(init.body)).toEqual({ query: 'test query', max_results: 5 });
  },
);

it('does not use another credential, retry a failure, or open a result URL', async () => {
  const request = searchRequest('muse', OLLAMA_SEARCH);
  vi.stubEnv('OLLAMA_API_KEY', '');
  vi.stubEnv('BRAVE_SEARCH_API_KEY', 'brave-test');
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('private upstream error', { status: 403 }));
  vi.stubGlobal('fetch', fetcher);
  await expect(execute(request, runContext(), call)).rejects.toThrow('OLLAMA_API_KEY');
  expect(fetcher).not.toHaveBeenCalled();
  vi.stubEnv('OLLAMA_API_KEY', 'ollama-test');
  await expect(execute(request, runContext(), call)).rejects.toThrow('HTTP 403');
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('keeps Ollama native tools and JSON actions in sync when tools or provider are disabled', async () => {
  const request = searchRequest('ollama', OLLAMA_SEARCH);
  const names = () => outputFormat(request).properties.action.enum;
  expect(names()).toContain('search_web');
  expect(outputFormat(request).properties).toHaveProperty('query');
  request.options.enableTools = false;
  expect(names()).not.toContain('search_web');
  await expect(
    executeTool(request, 'search_web', { query: 'test' }, runContext().signal, {
      workspace: '/work',
      isolated: false,
      profile: '',
    }),
  ).rejects.toHaveProperty('code', 'unsupported_permission');
});

it.each(['claude', 'codex', 'grok'])(
  'keeps %s on its native route even with a stale searchProvider option',
  (backend) => {
    expect(tools(searchRequest(backend, OLLAMA_SEARCH)).map(({ name }) => name)).not.toContain('search_web');
  },
);
