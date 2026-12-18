// ACP（Agent Client Protocol。改行区切りの JSON-RPC 2.0 を標準入出力で）の接続。CLI のエージェント（agy・Grok Build）と話す共通部品。
// クライアントの能力は何も申告しない前提（fs・terminal なし）: エージェントからの問い合わせのうち、権限は断り、ほかは拒否する。

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { BackendError, classifyErrorText } from '../types.ts';

export type Json = Record<string, unknown>;
export const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export interface AcpCommand {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
}

export interface AcpHandlers {
  /** エラーの文面に出す CLI の名前（「agy」など） */
  label: string;
  /** 秘密の値。出力に出たら止め、エラーの文面からは伏せる */
  secrets: readonly string[];
  onNotification: (message: Json) => void;
}

/** 秘密の値を伏せる */
export function redact(text: string, secrets: readonly string[]): string {
  return secrets.reduce((result, secret) => (secret ? result.split(secret).join('[REDACTED]') : result), text);
}

export class AcpConnection {
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #pending = new Map<number, { resolve: (value: Json) => void; reject: (error: Error) => void }>();
  readonly #handlers: AcpHandlers;
  #nextId = 1;
  #closed: Error | null = null;
  stderr = '';
  /** 子プロセスが終わったら解決する（一時フォルダを消す前に待つ。Windows では終わるまでファイルを握っている） */
  readonly exited: Promise<void>;

  constructor(spec: AcpCommand, handlers: AcpHandlers) {
    this.#handlers = handlers;
    const { label, secrets } = handlers;
    this.#child = spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      env: spec.env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.#child.stderr.setEncoding('utf8');
    // エラーの説明に使う末尾だけ残す。秘密の値は伏せる
    this.#child.stderr.on('data', (chunk: string) => {
      this.stderr = (this.stderr + redact(chunk, secrets)).slice(-4000);
    });
    this.#child.stdin.on('error', (error) => this.fail(error));
    const lines = createInterface({ input: this.#child.stdout });
    lines.on('line', (line) => {
      if (secrets.some((secret) => secret && line.includes(secret))) {
        this.fail(new BackendError('internal', `${label} の出力に秘密の値が含まれていたため、止めました。`));
        return;
      }
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      if (isObject(message)) this.#receive(message);
    });
    this.exited = new Promise((resolve) => {
      this.#child.once('error', () => resolve());
      this.#child.once('close', () => resolve());
    });
    this.#child.on('error', (error) => this.fail(error));
    this.#child.on('close', (code) => {
      this.fail(new Error(`${label} exited (${String(code)}): ${this.stderr.trim().slice(-300)}`));
    });
  }

  #receive(message: Json): void {
    if (typeof message.method === 'string') {
      if (message.id !== undefined) this.#answerCallback(message);
      else this.#handlers.onNotification(message);
      return;
    }
    const pending = typeof message.id === 'number' ? this.#pending.get(message.id) : undefined;
    if (!pending) return;
    this.#pending.delete(message.id as number);
    if (isObject(message.error)) {
      const { label } = this.#handlers;
      const text = typeof message.error.message === 'string' ? message.error.message : `${label} request failed`;
      const code = message.error.code === -32000 ? 'auth' : classifyErrorText(text);
      pending.reject(new BackendError(code, `${label}: ${text}`));
    } else pending.resolve(isObject(message.result) ? message.result : {});
  }

  /** エージェントからの問い合わせ: 権限はすべて断る。ほかの要求（fs・terminal など）は申告していないので拒否する */
  #answerCallback(message: Json): void {
    if (message.method === 'session/request_permission') {
      this.#write({ jsonrpc: '2.0', id: message.id, result: { outcome: { outcome: 'cancelled' } } });
      return;
    }
    this.#write({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Not available in AI Guild' } });
  }

  #write(message: Json): void {
    if (this.#closed) return;
    this.#child.stdin.write(JSON.stringify(message) + '\n');
  }

  request(method: string, params: Json): Promise<Json> {
    if (this.#closed) return Promise.reject(this.#closed);
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      this.#pending.set(id, { resolve, reject });
      this.#write({ jsonrpc: '2.0', id, method, params });
    });
  }

  /** 止めたか閉じたか（それ以後は要求を送れない） */
  get closed(): boolean {
    return this.#closed !== null;
  }

  notify(method: string, params: Json): void {
    this.#write({ jsonrpc: '2.0', method, params });
  }

  fail(error: Error): void {
    if (this.#closed) return;
    this.#closed = error;
    for (const pending of this.#pending.values()) pending.reject(error);
    this.#pending.clear();
    this.#child.kill('SIGKILL');
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = new Error('closed');
    this.#child.stdin.end();
    this.#child.kill('SIGTERM');
    // 終わらなければ強制的に止める（exited を待つ側が止まらないように）
    const timer = setTimeout(() => this.#child.kill('SIGKILL'), 3000);
    timer.unref();
    void this.exited.then(() => clearTimeout(timer));
  }
}

/**
 * 終わったセッションを消す（CLI の履歴に残さない。method はエージェントの拡張メソッド）。
 * 待つのは timeoutMs まで。消せなくても投げない（接続が切れたあとなどは、残るだけ）
 */
export async function forgetSession(
  connection: AcpConnection,
  method: string,
  sessionId: string,
  timeoutMs = 5000,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
  });
  const forgotten = connection.request(method, { sessionId }).then(
    () => undefined,
    () => undefined,
  );
  await Promise.race([forgotten, expired]);
  clearTimeout(timer);
}

/** initialize を送り、エージェントが申告した認証方式の ID を返す */
export async function initializeAcp(connection: AcpConnection, label: string): Promise<string[]> {
  const init = await connection.request('initialize', {
    protocolVersion: 1,
    clientCapabilities: {},
    clientInfo: { name: 'agent_guild', version: '1' },
  });
  if (init.protocolVersion !== 1) throw new BackendError('internal', `${label}: ACP protocol version mismatch`);
  const methods = Array.isArray(init.authMethods) ? init.authMethods : [];
  return methods.flatMap((method) => (isObject(method) && typeof method.id === 'string' ? [method.id] : []));
}
