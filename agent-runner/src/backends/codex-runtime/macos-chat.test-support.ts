import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import ts from 'typescript';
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

// 説明中の使用例や引数型の中の同名メソッドは、tools 直下の宣言に数えない。
function declaresCommand(description: string) {
  for (const block of description.split(/(?=declare const tools:\s*\{)/)) {
    if (!block.startsWith('declare const tools:')) continue;
    const [statement] = ts.createSourceFile('tools.ts', block, ts.ScriptTarget.Latest).statements;
    if (!statement || !ts.isVariableStatement(statement)) continue;
    const type = statement.declarationList.declarations[0]?.type;
    if (!type || !ts.isTypeLiteralNode(type)) continue;
    if (type.members.some((m) => ts.isMethodSignature(m) && ts.isIdentifier(m.name) && m.name.text === 'exec_command'))
      return true;
  }
  return false;
}

function toolLabel(tool: unknown): string {
  if (!object(tool)) return '?';
  const label = (value: unknown) => (typeof value === 'string' && /^[\w.-]{1,80}$/.test(value) ? value : '?');
  const nested = Array.isArray(tool.tools) ? `[${tool.tools.map(toolLabel).join(', ')}]` : '';
  return `${label(tool.type)}/${label(tool.name)}${nested}`;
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
        declaresCommand(fn.description),
    )
  );
}

export function expectCommandRequest(batch: Item) {
  const input: unknown[] = Array.isArray(batch.input) ? batch.input : [];
  const extra = input.filter(object).filter((item) => item.type === 'additional_tools');
  const tools: unknown[] = Array.isArray(batch.tools) ? (batch.tools.slice() as unknown[]) : [];
  for (const item of extra) {
    if (Array.isArray(item.tools)) tools.push(...(item.tools as unknown[]));
  }
  // 失敗時の差分にも本文・説明・プロンプトを含めない。
  const summary = `SDK tools [${tools.map(toolLabel).join(', ')}]`;
  expect(
    JSON.stringify(batch.input)?.includes('WORKSPACE_DISCOVERY_SENTINEL'),
    `workspace instructions / ${summary}`,
  ).toBe(false);
  for (const item of extra) {
    expect(item.role === 'developer', `additional_tools role / ${summary}`).toBe(true);
    expect(Array.isArray(item.tools), `additional_tools array / ${summary}`).toBe(true);
  }
  expect(tools.some(commandTool), `missing shell or exec_command / ${summary}`).toBe(true);
  expect(/read_file|read_skill|fetch_url|search_web/.test(JSON.stringify(tools)), `app tool / ${summary}`).toBe(false);
}
