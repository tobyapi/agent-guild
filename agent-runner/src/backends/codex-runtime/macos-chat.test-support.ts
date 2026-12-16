import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { expect } from 'vitest';
import { object, type Item } from '../api/json.ts';

export function inference(outputs: Item[][]) {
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

// app-server は検索やツール応答後の再送も含め、アプリの道具とネイティブ検索だけ。
export function expectReadOnlyRequest(batch: Item) {
  expect(JSON.stringify(batch.input)).not.toMatch(/additional_tools|skills_instructions|WORKSPACE_DISCOVERY_SENTINEL/);
  expect(Array.isArray(batch.tools)).toBe(true);
  for (const tool of batch.tools as unknown[]) {
    if (object(tool) && tool.type === 'web_search') continue;
    expect(tool).toMatchObject({ type: 'function' });
    expect(object(tool) && tool.name).toMatch(/^(read_file|read_skill|fetch_url|search_web)$/);
  }
}

function commandTool(tool: unknown): boolean {
  if (!object(tool)) return false;
  if (tool.type === 'function' && (tool.name === 'shell' || tool.name === 'exec_command')) return true;
  // CLI 0.172.0 の functions.exec は使用例にも exec_command があるため、型宣言を見る。
  return (
    tool.type === 'namespace' &&
    tool.name === 'functions' &&
    Array.isArray(tool.tools) &&
    tool.tools.some(
      (fn: unknown) =>
        object(fn) &&
        fn.type === 'custom' &&
        fn.name === 'exec' &&
        typeof fn.description === 'string' &&
        /declare const tools:\s*\{\s*exec_command\s*\(/.test(fn.description),
    )
  );
}

export function expectCommandRequest(batch: Item) {
  expect(JSON.stringify(batch.input)).not.toContain('WORKSPACE_DISCOVERY_SENTINEL');
  const input: unknown[] = Array.isArray(batch.input) ? batch.input : [];
  const extra = input.filter(object).filter((item) => item.type === 'additional_tools');
  const tools: unknown[] = Array.isArray(batch.tools) ? (batch.tools.slice() as unknown[]) : [];
  for (const item of extra) {
    expect(item.role).toBe('developer');
    expect(Array.isArray(item.tools)).toBe(true);
    tools.push(...(item.tools as unknown[]));
  }
  expect(tools.some(commandTool)).toBe(true);
  expect(JSON.stringify(tools)).not.toMatch(/read_file|read_skill|fetch_url|search_web/);
}
