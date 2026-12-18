// ACP での1回の会話（会話だけ）: 初期化 → 認証 → セッション → モデルを固定 → 発言 →（指定があれば）セッションを消す。
// エージェントが道具を呼んだら実行を止める（道具の囲いの効き方を確かめるまで、道具は使わせない）。

import { BackendError, type RunContext } from '../types.ts';
import { AcpConnection, forgetSession, initializeAcp, isObject, type AcpCommand, type Json } from './connection.ts';

export interface AcpTurn {
  /** エラーの文面に出す CLI の名前 */
  label: string;
  /** session/new の作業場所 */
  workspace: string;
  /** 使う認証方式の候補（先のものを優先し、エージェントが申告したものだけを使う） */
  authMethods: readonly string[];
  /** authenticate に添える _meta（なければ付けない） */
  authMeta?: Json;
  /** session/new に添える _meta（なければ付けない。例: Grok Build の systemPromptOverride） */
  sessionMeta?: Json;
  /** セッションの設定（configOptions の model）で固定するモデル。null なら CLI の既定のまま */
  model: string | null;
  /** 終わったセッションを消す拡張メソッド（CLI の履歴に残さない。例: Grok Build の _x.ai/session/delete） */
  forgetSession?: string;
  prompt: string;
  /** 秘密の値（出力に出たら止める） */
  secrets: readonly string[];
  /** 道具の呼び出しを見たときの失敗の文面 */
  toolBlocked: string;
}

interface TurnState {
  text: string;
  failure: Error | null;
  connection: AcpConnection | null;
  sessionId: string | null;
}

/** セッションの設定（configOptions）からモデルの現在値 */
function currentModel(result: Json): string | undefined {
  const options = Array.isArray(result.configOptions) ? result.configOptions : [];
  const model = options.find((option): option is Json => isObject(option) && option.id === 'model');
  return model && typeof model.currentValue === 'string' ? model.currentValue : undefined;
}

async function authenticate(connection: AcpConnection, turn: AcpTurn): Promise<void> {
  const offered = await initializeAcp(connection, turn.label);
  const methodId = turn.authMethods.find((method) => offered.includes(method));
  if (methodId === undefined)
    throw new BackendError('auth', `${turn.label}: ${turn.authMethods.join(' / ')} is not available`);
  await connection.request('authenticate', { methodId, ...(turn.authMeta ? { _meta: turn.authMeta } : {}) });
}

async function pinModel(connection: AcpConnection, session: Json, sessionId: string, turn: AcpTurn): Promise<void> {
  if (turn.model === null || currentModel(session) === turn.model) return;
  const selected = await connection.request('session/set_config_option', {
    sessionId,
    configId: 'model',
    value: turn.model,
  });
  if (currentModel(selected) !== turn.model)
    throw new BackendError('model_not_found', `${turn.label}: model ${turn.model} is not available`);
}

/** 認証してセッションを作り、モデルを固定する。使うモデル（固定しないときは CLI の現在のモデル。分からなければ null） */
async function openSession(
  connection: AcpConnection,
  turn: AcpTurn,
  state: TurnState,
): Promise<{ sessionId: string; model: string | null }> {
  await authenticate(connection, turn);
  const session = await connection.request('session/new', {
    cwd: turn.workspace,
    mcpServers: [],
    ...(turn.sessionMeta ? { _meta: turn.sessionMeta } : {}),
  });
  const sessionId = session.sessionId;
  if (typeof sessionId !== 'string' || !sessionId) throw new BackendError('internal', `${turn.label}: no session ID`);
  state.sessionId = sessionId;
  await pinModel(connection, session, sessionId, turn);
  return { sessionId, model: turn.model ?? currentModel(session) ?? null };
}

/** 止めた接続のセッションを、新しく起動したエージェントから消すときに待つ長さ */
const FORGET_TIMEOUT_MS = 15_000;

/**
 * 終わったセッションを消す（turn.forgetSession の指定があるときだけ）。接続を止めたあと（道具・取り消し）は、
 * 同じ起動のしかたで新しいエージェントを起動して消す（Grok Build 2.0.21 は initialize だけで消せる）。消せなくても投げない
 */
async function forget(spec: AcpCommand, connection: AcpConnection, turn: AcpTurn, sessionId: string): Promise<void> {
  const method = turn.forgetSession;
  if (!method) return;
  if (!connection.closed) return forgetSession(connection, method, sessionId);
  const fresh = new AcpConnection(spec, { label: turn.label, secrets: turn.secrets, onNotification: () => undefined });
  const timer = setTimeout(
    () => fresh.fail(new BackendError('timeout', `${turn.label}: no answer`)),
    FORGET_TIMEOUT_MS,
  );
  try {
    await initializeAcp(fresh, turn.label);
    await forgetSession(fresh, method, sessionId);
  } catch {
    // 消せなければ、CLI の履歴に残るだけ
  } finally {
    clearTimeout(timer);
    fresh.close();
    await fresh.exited;
  }
}

const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;

/** session/prompt の結果に使用量があれば知らせる（エージェントによっては無い） */
function reportUsage(result: Json, model: string | null, context: RunContext): void {
  if (!isObject(result.usage)) return;
  const inputTokens = count(result.usage.inputTokens);
  const outputTokens = count(result.usage.outputTokens);
  if (inputTokens === undefined && outputTokens === undefined) return;
  context.onUsage({ ...(model ? { model } : {}), inputTokens, outputTokens });
}

/** 1回の会話。最終の文章を返す */
export async function runAcpTurn(spec: AcpCommand, turn: AcpTurn, context: RunContext): Promise<string> {
  const state: TurnState = { text: '', failure: null, connection: null, sessionId: null };
  const onNotification = (message: Json) => {
    if (message.method !== 'session/update' || !isObject(message.params) || !isObject(message.params.update)) return;
    const update = message.params.update;
    if (update.sessionUpdate === 'agent_message_chunk' && isObject(update.content)) {
      if (typeof update.content.text === 'string') state.text += update.content.text;
    } else if (update.sessionUpdate === 'tool_call') {
      state.failure = new BackendError('unsupported_permission', turn.toolBlocked);
      state.connection?.fail(state.failure);
    }
  };
  const connection = new AcpConnection(spec, { label: turn.label, secrets: turn.secrets, onNotification });
  state.connection = connection;
  const abort = () => connection.fail(new BackendError('cancelled', 'cancelled'));
  context.signal.addEventListener('abort', abort, { once: true });
  try {
    const { sessionId, model } = await openSession(connection, turn, state);
    if (model) context.onUsage({ model });
    const abortPrompt = () => connection.notify('session/cancel', { sessionId });
    context.signal.addEventListener('abort', abortPrompt, { once: true });
    const result = await connection.request('session/prompt', {
      sessionId,
      prompt: [{ type: 'text', text: turn.prompt }],
    });
    context.signal.removeEventListener('abort', abortPrompt);
    if (state.failure) throw state.failure;
    if (result.stopReason === 'refusal') throw new BackendError('response_blocked', `${turn.label}: the model refused`);
    if (result.stopReason === 'max_tokens')
      throw new BackendError('response_truncated', `${turn.label}: response truncated`);
    reportUsage(result, model, context);
    return state.text;
  } catch (error) {
    if (state.failure) throw state.failure;
    throw error;
  } finally {
    context.signal.removeEventListener('abort', abort);
    if (state.sessionId) await forget(spec, connection, turn, state.sessionId);
    connection.close();
    // 子プロセスが終わるまで待つ（呼び出し側が作業用の一時フォルダを消せるように）
    await connection.exited;
  }
}
