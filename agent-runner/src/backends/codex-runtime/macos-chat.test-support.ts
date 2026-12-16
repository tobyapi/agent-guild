import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Item } from '../api/json.ts';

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
