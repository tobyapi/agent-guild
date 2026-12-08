import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import { json, object, type Item } from '../api/json.ts';
import { BackendError } from '../types.ts';

const failed = () => new BackendError('internal', 'Codex app-server stopped before completing the turn.');
const LIMIT = 8 * 1024 * 1024;

/** A single consumer reads replies and requests in wire order. Bound stdout before parsing a JSON line. */
async function* messages(child: ChildProcessWithoutNullStreams): AsyncGenerator<Item> {
  let pieces: Buffer[] = [];
  let size = 0;
  for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
    for (let start = 0; start < chunk.length;) {
      const end = chunk.indexOf(10, start);
      const piece = chunk.subarray(start, end < 0 ? chunk.length : end);
      size += piece.length;
      if (size > LIMIT) throw failed();
      pieces.push(piece);
      if (end < 0) break;
      const line = Buffer.concat(pieces, size).toString('utf8');
      pieces = [];
      size = 0;
      if (line.trim()) yield json(line);
      start = end + 1;
    }
  }
  throw failed();
}

export class AppServer {
  readonly child: ChildProcessWithoutNullStreams;
  readonly #messages: AsyncGenerator<Item>;
  readonly #closed: Promise<unknown>;
  #sequence = 0;
  constructor(executable: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
    this.child = spawn(executable, args, { cwd, env, stdio: 'pipe', detached: true });
    this.#closed = once(this.child, 'close').catch(() => {});
    // A closed peer can reject a queued write. The read side reports child exit.
    this.child.stdin.on('error', () => {});
    this.child.stderr.resume();
    this.#messages = messages(this.child);
  }
  stop = (): void => {
    const pid = this.child.pid;
    if (pid !== undefined) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        /* Already closed. */
      }
    }
  };
  async close(): Promise<void> {
    this.stop();
    this.child.stdin.destroy();
    await this.#closed;
  }
  send(message: Item): void {
    if (!this.child.stdin.writable) throw failed();
    this.child.stdin.write(JSON.stringify(message) + '\n');
  }
  async next(): Promise<Item> {
    const next = await this.#messages.next();
    if (next.done) throw failed();
    return next.value;
  }
  async request(method: string, params: Item): Promise<Item> {
    const id = ++this.#sequence;
    this.send({ method, id, params });
    for (;;) {
      const msg = await this.next();
      if (msg.id === id && !msg.method) {
        if (!object(msg.result)) throw failed();
        return msg.result;
      }
      // The client authorizes no unsolicited callbacks during setup.
      if (msg.id !== undefined) throw failed();
    }
  }
}
