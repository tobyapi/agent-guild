// ACP（Agent Client Protocol。改行区切りの JSON-RPC 2.0 を標準入出力で）の最小のクライアント。
// 初版は会話だけ: クライアントの能力は何も申告せず（fs・terminal なし）、権限の問い合わせはすべて断り、
// agy が道具を呼んだら実行を止める（道具の囲いの効き方を確かめるまで）。

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { BackendError, classifyErrorText, type RunContext } from '../types.ts';

type Json = Record<string, unknown>;
const object = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

export interface AcpCommand {
  command: string;
  args: string[];
  env: Record<string, string>;
  cwd: string;
}

export interface AcpTurn {
  /** session/new の作業場所 */
  workspace: string;
  authMethod: string;
  model: string;
  prompt: string;
  /** 秘密の値（出力に出たら止める） */
  secret: string;
}

/** 道具の呼び出しを見たときの失敗（初版は道具を使わせない） */
export const TOOL_CALL_BLOCKED =
  'agy が道具を使おうとしたため、実行を止めました（この版の agy では道具を使えません）。';

class AcpConnection {
  readonly #child: ChildProcessWithoutNullStreams;
  readonly #pending = new Map<number, { resolve: (value: Json) => void; reject: (error: Error) => void }>();
  readonly #onNotification: (message: Json) => void;
  #nextId = 1;
  #closed: Error | null = null;
  stderr = '';

  constructor(spec: AcpCommand, onNotification: (message: Json) => void, secret: string) {
    this.#onNotification = onNotification;
    this.#child = spawn(spec.command, spec.args, { cwd: spec.cwd, env: spec.env, stdio: ['pipe', 'pipe', 'pipe'] });
    this.#child.stderr.setEncoding('utf8');
    // エラーの説明に使う末尾だけ残す。秘密の値は伏せる
    this.#child.stderr.on('data', (chunk: string) => {
      const redacted = secret ? chunk.split(secret).join('[REDACTED]') : chunk;
      this.stderr = (this.stderr + redacted).slice(-4000);
    });
    const lines = createInterface({ input: this.#child.stdout });
    lines.on('line', (line) => {
      if (secret && line.includes(secret)) {
        this.fail(new BackendError('internal', 'agy の出力に秘密の値が含まれていたため、止めました。'));
        return;
      }
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        return;
      }
      if (object(message)) this.#receive(message);
    });
    this.#child.on('error', (error) => this.fail(error));
    this.#child.on('close', (code) => {
      this.fail(new Error(`agy exited (${String(code)}): ${this.stderr.trim().slice(-300)}`));
    });
  }

  #receive(message: Json): void {
    if (typeof message.method === 'string') {
      if (message.id !== undefined) this.#answerCallback(message);
      else this.#onNotification(message);
      return;
    }
    const pending = typeof message.id === 'number' ? this.#pending.get(message.id) : undefined;
    if (!pending) return;
    this.#pending.delete(message.id as number);
    if (object(message.error)) {
      const text = typeof message.error.message === 'string' ? message.error.message : 'agy request failed';
      pending.reject(new BackendError(classifyErrorText(text), `agy: ${text}`));
    } else pending.resolve(object(message.result) ? message.result : {});
  }

  /** agy からの問い合わせ: 権限はすべて断る。ほかの要求（fs・terminal など）は申告していないので拒否する */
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
  }
}

/** セッションの設定（configOptions）からモデルの現在値 */
function currentModel(result: Json): string | undefined {
  const options = Array.isArray(result.configOptions) ? result.configOptions : [];
  const model = options.find((option): option is Json => object(option) && option.id === 'model');
  return model && typeof model.currentValue === 'string' ? model.currentValue : undefined;
}

async function authenticate(connection: AcpConnection, authMethod: string): Promise<void> {
  const init = await connection.request('initialize', {
    protocolVersion: 1,
    clientCapabilities: {},
    clientInfo: { name: 'agent_guild', version: '1' },
  });
  if (init.protocolVersion !== 1) throw new BackendError('internal', 'agy: ACP protocol version mismatch');
  const methods = Array.isArray(init.authMethods) ? init.authMethods : [];
  if (!methods.some((method) => object(method) && method.id === authMethod))
    throw new BackendError('auth', `agy: ${authMethod} is not available`);
  await connection.request('authenticate', { methodId: authMethod });
}

/** 1回の会話: 初期化 → API キーで認証 → セッション → モデルを固定 → 発言。最終の文章を返す */
export async function runAcpTurn(spec: AcpCommand, turn: AcpTurn, context: RunContext): Promise<string> {
  const state: { text: string; failure: Error | null; connection: AcpConnection | null } = {
    text: '',
    failure: null,
    connection: null,
  };
  const onNotification = (message: Json) => {
    if (message.method !== 'session/update' || !object(message.params) || !object(message.params.update)) return;
    const update = message.params.update;
    if (update.sessionUpdate === 'agent_message_chunk' && object(update.content)) {
      if (typeof update.content.text === 'string') state.text += update.content.text;
    } else if (update.sessionUpdate === 'tool_call') {
      state.failure = new BackendError('unsupported_permission', TOOL_CALL_BLOCKED);
      state.connection?.fail(state.failure);
    }
  };
  const connection = new AcpConnection(spec, onNotification, turn.secret);
  state.connection = connection;
  const abort = () => connection.fail(new BackendError('cancelled', 'cancelled'));
  context.signal.addEventListener('abort', abort, { once: true });
  try {
    await authenticate(connection, turn.authMethod);
    const session = await connection.request('session/new', { cwd: turn.workspace, mcpServers: [] });
    const sessionId = session.sessionId;
    if (typeof sessionId !== 'string' || !sessionId) throw new BackendError('internal', 'agy: no session ID');
    if (currentModel(session) !== turn.model) {
      const selected = await connection.request('session/set_config_option', {
        sessionId,
        configId: 'model',
        value: turn.model,
      });
      if (currentModel(selected) !== turn.model)
        throw new BackendError('model_not_found', `agy: model ${turn.model} is not available`);
    }
    context.onUsage({ model: turn.model });
    const abortPrompt = () => connection.notify('session/cancel', { sessionId });
    context.signal.addEventListener('abort', abortPrompt, { once: true });
    const result = await connection.request('session/prompt', {
      sessionId,
      prompt: [{ type: 'text', text: turn.prompt }],
    });
    context.signal.removeEventListener('abort', abortPrompt);
    if (state.failure) throw state.failure;
    if (result.stopReason === 'refusal') throw new BackendError('response_blocked', 'agy: the model refused');
    if (result.stopReason === 'max_tokens') throw new BackendError('response_truncated', 'agy: response truncated');
    return state.text;
  } catch (error) {
    if (state.failure) throw state.failure;
    throw error;
  } finally {
    context.signal.removeEventListener('abort', abort);
    connection.close();
  }
}
