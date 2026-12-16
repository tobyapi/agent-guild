import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runCodex } from '../codex-runtime.ts';
import { museProvider } from '../muse.ts';
import { runContext, runRequest } from '../run.test-support.ts';
import { nativeCodex } from './executable.ts';
import { createRequire } from 'node:module';
import type { Item } from '../api/json.ts';

const bundled = nativeCodex(dirname(createRequire(import.meta.url).resolve('@openai/codex/package.json')));
const executable = process.env.GUILD_MAC_CHAT_TEST_CLI ?? bundled?.path;
if (process.env.GUILD_REQUIRE_MAC_CHAT_CLI === '1' && !executable)
  throw new Error('Mac permission test requires the native Codex CLI');
let root: string;
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'guild-mac-chat-')));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await rm(root, { recursive: true, force: true });
});

function inference(outputs: Item[][]) {
  const requests: Item[] = [];
  async function respond(req: IncomingMessage, res: ServerResponse) {
    const chunks: Buffer[] = [];
    for await (const part of req as AsyncIterable<Buffer>) chunks.push(part);
    const request = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Item;
    requests.push(request);
    const items = outputs[requests.length - 1] ?? [];
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const response = { id: 'resp', object: 'response', created_at: 0, model: request.model, output: [] };
    for (const event of [
      { type: 'response.created', response: { ...response, status: 'in_progress' } },
      ...items.map((item) => ({ type: 'response.output_item.done', item })),
      {
        type: 'response.completed',
        response: { ...response, status: 'completed', usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } },
      },
    ])
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    res.end();
  }
  const server = createServer((req, res) => {
    void respond(req, res).catch(() => res.destroy());
  });
  return { server, requests };
}

const final = {
  type: 'message',
  id: 'message',
  role: 'assistant',
  phase: 'final_answer',
  content: [{ type: 'output_text', text: 'fixture complete' }],
};
const read = {
  type: 'function_call',
  id: 'fc',
  call_id: 'call',
  name: 'read_file',
  arguments: JSON.stringify({ path: 'note.txt' }),
};

async function fixture(backend: string, port: number) {
  const request = {
    ...runRequest(backend),
    workspace: join(root, 'work'),
    stateDir: join(root, 'state'),
    model: backend === 'codex' ? 'gpt-6.2-sol' : 'muse-spark-1.3',
  };
  await mkdir(request.workspace);
  await writeFile(join(request.workspace, 'note.txt'), 'permission fixture');
  await writeFile(join(request.workspace, 'AGENTS.md'), 'WORKSPACE_DISCOVERY_SENTINEL');
  for (const key of Object.keys(request.permissions) as (keyof typeof request.permissions)[])
    request.permissions[key] = false;
  const provider = museProvider(request.stateDir, { MODEL_API_KEY: 'local-fixture', PATH: process.env.PATH });
  if (backend === 'codex') {
    provider.home = 'per-run';
    provider.env.CODEX_HOME = join(root, 'desktop');
    await mkdir(provider.env.CODEX_HOME);
    await writeFile(
      join(provider.env.CODEX_HOME, 'auth.json'),
      JSON.stringify({ OPENAI_API_KEY: 'synthetic-fixture' }),
    );
  }
  provider.config.model_providers = {
    fixture: {
      name: 'Fixture',
      base_url: `http://127.0.0.1:${port}/v1`,
      env_key: 'MODEL_API_KEY',
      wire_api: 'responses',
      supports_websockets: false,
      requires_openai_auth: false,
    },
  };
  provider.config.model_provider = 'fixture';

  return { request, provider };
}

it.skipIf(process.platform !== 'darwin' || !executable).each(['codex', 'muse'])(
  '%s uses only the application tool grants on successive real CLI conversations',
  async (backend) => {
    vi.stubEnv('GUILD_CODEX_PATH', executable);
    const search = { ...read, name: 'search_web', arguments: '{"query":"fixture query"}' };
    const { server, requests } = inference([
      [final],
      [read],
      [final],
      [final],
      [final],
      [final],
      backend === 'muse' ? [search] : [final],
      [final],
      [final],
      [final],
    ]);
    server.listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('Expected loopback address');
      const { request, provider } = await fixture(backend, addr.port);
      const context = runContext(AbortSignal.timeout(45_000));
      expect(await runCodex(request, context, provider)).toBe('fixture complete');
      expect(requests[0]!.tools).toEqual([]);
      request.permissions.readFiles = true;
      expect(await runCodex(request, context, provider)).toBe('fixture complete');
      expect(requests[1]?.tools).toMatchObject([{ type: 'function', name: 'read_file' }]);
      expect(JSON.stringify(requests[2]?.input)).toContain('permission fixture');
      request.permissions.readFiles = false;
      request.permissions.skills = true;
      expect(await runCodex(request, context, provider)).toBe('fixture complete');
      expect(requests[3]?.tools).toMatchObject([{ type: 'function', name: 'read_skill' }]);
      request.permissions.skills = false;
      request.permissions.webFetch = true;
      expect(await runCodex(request, context, provider)).toBe('fixture complete');
      expect(requests[4]?.tools).toMatchObject([{ type: 'function', name: 'fetch_url' }]);
      request.permissions.webFetch = false;
      expect(await runCodex(request, context, provider)).toBe('fixture complete');
      expect(requests[5]!.tools).toEqual([]);
      expect(JSON.stringify(requests[5]?.input)).not.toContain('permission fixture');
      if (backend === 'codex') {
        request.permissions.webSearch = true;
        request.permissions.webFetch = true;
        expect(await runCodex(request, context, provider)).toBe('fixture complete');
        expect(requests[6]!.tools).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'web_search' })]));
      } else {
        vi.stubEnv('OLLAMA_API_KEY', 'synthetic-search');
        const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
          Response.json({
            results: [{ title: 'fixture result', url: 'https://example.org/', content: 'search fixture returned' }],
          }),
        );
        vi.stubGlobal('fetch', fetcher);
        request.permissions.webSearch = true;
        expect(await runCodex(request, context, provider)).toBe('fixture complete');
        expect(requests[6]!.tools).toMatchObject([{ type: 'function', name: 'search_web' }]);
        expect(JSON.stringify(requests[7]?.input)).toContain('search fixture returned');
        request.options.searchProvider = 'Off';
        expect(await runCodex(request, context, provider)).toBe('fixture complete');
        expect(requests[8]!.tools).toEqual([]);
        expect(fetcher).toHaveBeenCalledTimes(1);
      }
      // 案C: コマンドを許すと、Codex は Windows・Linux と同じ SDK 経路（Codex CLI の sandbox と内蔵シェル）で動く。
      // アプリの道具（read_file など）は SDK 経路では渡さない。Muse は app-server 経路の読み取り専用のままで、起動前に拒否する
      Object.assign(request.permissions, {
        webSearch: false,
        webFetch: false,
        readFiles: true,
        writeFiles: true,
        runCommands: true,
        skills: true,
      });
      const next = requests.length;
      if (backend === 'codex') {
        expect(await runCodex(request, context, provider)).toBe('fixture complete');
        const names = JSON.stringify(requests[next]?.tools);
        expect(names).toMatch(/shell|exec_command/);
        expect(names).not.toContain('read_file');
      } else {
        await expect(runCodex(request, context, provider)).rejects.toMatchObject({ code: 'unsupported_permission' });
        expect(requests.length).toBe(next);
      }
      expect(await readdir(request.stateDir)).toEqual([]);
      for (const batch of requests) {
        expect(JSON.stringify(batch.input)).not.toMatch(
          /additional_tools|skills_instructions|WORKSPACE_DISCOVERY_SENTINEL/,
        );
      }
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  },
  50_000,
);
