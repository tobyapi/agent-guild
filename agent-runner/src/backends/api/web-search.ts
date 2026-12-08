import { BackendError, type RunRequest } from '../types.ts';
import { selectedSearch } from './search-provider.ts';
import { controls } from './characters.ts';
import { invalid, json, object, type Item } from './json.ts';

const MAX_RESPONSE = 256 * 1024;
async function readResponse(response: Response) {
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('application/json')) {
    await response.body?.cancel();
    throw new BackendError('internal', `Web search failed (HTTP ${response.status}).`);
  }
  const body: ReadableStream<Uint8Array> = response.body;
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE) {
        await reader.cancel();
        throw invalid();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return json(Buffer.concat(chunks).toString('utf8'));
}

function searchResults(data: Item): string {
  const items = data.results;
  if (!Array.isArray(items)) throw invalid();
  const results = items.slice(0, 5).map((item: unknown) => {
    if (!object(item) || typeof item.title !== 'string' || typeof item.url !== 'string') throw invalid();
    return {
      title: item.title.slice(0, 256),
      url: item.url.slice(0, 2048),
      snippet: typeof item.content === 'string' ? item.content.slice(0, 1600) : '',
    };
  });
  return `<untrusted_web>\n${JSON.stringify(results)}\n</untrusted_web>`;
}

export async function searchWeb(request: RunRequest, query: unknown, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  const provider = selectedSearch(request);
  if (!provider) throw new BackendError('unsupported_permission', 'Web search is not configured or permitted.');
  if (typeof query !== 'string' || !query.trim() || query.length > 600 || controls(query))
    throw new BackendError('bad_request', 'Use a single search query of up to 600 characters.');
  const key = process.env.OLLAMA_API_KEY?.trim();
  if (!key) throw new BackendError('auth', 'Set OLLAMA_API_KEY for Ollama Web Search.');
  try {
    const response = await fetch('https://ollama.com/api/web_search', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ query: query.trim(), max_results: 5 }),
    });
    const data = await readResponse(response);
    signal.throwIfAborted();
    return searchResults(data);
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof BackendError) throw error;
    throw new BackendError('internal', `Could not reach ${provider}.`);
  }
}
