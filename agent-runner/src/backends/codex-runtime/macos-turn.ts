import { activity } from '../describe.ts';
import { count } from '../../usage.ts';
import { object, type Item } from '../api/json.ts';
import { execute, tools } from '../api/tools.ts';
import { BackendError, type RunContext, type RunRequest } from '../types.ts';
import type { CodexProvider } from '../codex-runtime.ts';
import { incompatible } from './macos-config.ts';
import { AppServer } from './macos-rpc.ts';

function toolDefinitions(request: RunRequest) {
  return tools(request)
    .filter(({ name }) => name !== 'post')
    .map(({ name, description, parameters }) => ({
      type: 'function',
      name,
      description,
      inputSchema: parameters,
      deferLoading: false,
    }));
}

function emptyArray(value: unknown): boolean {
  return Array.isArray(value) && value.length === 0;
}

/**
 * app-server 経路（Mac の Muse と、コマンドを許していない Mac の Codex）の sandbox は、権限にかかわらず読み取り専用・通信なし。
 * 書き込み・コマンドはこの経路では出さない（macos-chat.ts の macChatPermissions。渡っていれば macChatUnenforceable で拒否）。
 * コマンドを許した Mac の Codex は SDK 経路で動く（codex-runtime.ts の usesMacChat）。
 */
export const MAC_CHAT_SANDBOX = 'read-only';

/** 応答の sandbox が読み取り専用・通信なしか。違えば起動しない（起動時の検査）。 */
export function expectedSandbox(sandbox: unknown): boolean {
  return object(sandbox) && sandbox.type === 'readOnly' && sandbox.networkAccess === false;
}

function isolatedThread(response: Item, model: string): string {
  const { thread, sandbox } = response;
  if (!object(thread) || typeof thread.id !== 'string' || !emptyArray(thread.environments)) throw incompatible();
  if (response.model !== model || response.approvalPolicy !== 'never' || !emptyArray(response.instructionSources))
    throw incompatible();
  if (!expectedSandbox(sandbox)) throw incompatible();
  return thread.id;
}

function instructions(request: RunRequest): string {
  if (!request.permissions.skills || !request.skills.length) return request.systemPrompt;
  return (
    request.systemPrompt +
    '\nRegistered skills (use read_skill): ' +
    request.skills.map((skill) => skill.name).join(', ')
  );
}

export async function startChat(
  server: AppServer,
  cwd: string,
  model: string,
  request: RunRequest,
  provider: CodexProvider,
) {
  const config = await server.request('config/read', { cwd });
  if (!object(config.config) || Object.keys(config.config.mcp_servers ?? {}).length) throw incompatible();
  const thread = await server.request('thread/start', {
    model,
    ...(provider.config.model_provider ? { modelProvider: provider.config.model_provider } : {}),
    config: {
      model_context_window: provider.config.model_context_window,
      model_auto_compact_token_limit: provider.config.model_auto_compact_token_limit,
      model_reasoning_summary: provider.config.model_reasoning_summary,
    },
    allowProviderModelFallback: false,
    cwd,
    approvalPolicy: 'never',
    sandbox: MAC_CHAT_SANDBOX,
    developerInstructions: instructions(request),
    ephemeral: true,
    environments: [],
    selectedCapabilityRoots: [],
    dynamicTools: toolDefinitions(request),
  });
  const id = isolatedThread(thread, model);
  const mcp = await server.request('mcpServerStatus/list', { threadId: id, limit: 1 });
  if (!emptyArray(mcp.data) || mcp.nextCursor !== null) throw incompatible();
  return id;
}

async function toolReply(server: AppServer, msg: Item, request: RunRequest, context: RunContext, seen: Set<string>) {
  const p = msg.params;
  if (
    !object(p) ||
    typeof p.callId !== 'string' ||
    typeof p.tool !== 'string' ||
    p.namespace != null ||
    !toolDefinitions(request).some(({ name }) => name === p.tool) ||
    seen.has(p.callId) ||
    seen.size >= 100
  )
    throw new BackendError('unsupported_permission', 'Codex requested an unavailable tool.');
  seen.add(p.callId);
  context.onActivity(activity.tool(p.tool));
  const result = await execute(request, context, { id: p.callId, name: p.tool, args: JSON.stringify(p.arguments) });
  context.signal.throwIfAborted();
  server.send({ id: msg.id, result: { success: true, contentItems: [{ type: 'inputText', text: result }] } });
}

function reportUsage(p: Item, context: RunContext): void {
  if (!object(p.tokenUsage) || !object(p.tokenUsage.total)) return;
  context.onUsage({
    inputTokens: count(p.tokenUsage.total.inputTokens),
    outputTokens: count(p.tokenUsage.total.outputTokens),
  });
}

function isToolCallback(method: unknown, params: Item, threadId: string, turnId: string): boolean {
  return method === 'item/tool/call' && params.threadId === threadId && params.turnId === turnId;
}

function completedTurn(turn: unknown, id: string, provider: CodexProvider): boolean {
  if (!object(turn) || turn.id !== id) return false;
  if (turn.status === 'completed') return true;
  const detail =
    object(turn.error) && typeof turn.error.message === 'string' ? turn.error.message : 'Codex turn failed.';
  throw provider.failure(detail);
}

function reportCommand(item: unknown, context: RunContext): void {
  if (!object(item) || item.type !== 'commandExecution') return;
  context.onActivity(activity.command(typeof item.command === 'string' ? item.command : ''));
}

function completedMessage(item: unknown, text: string, context: RunContext): string {
  if (!object(item) || item.type !== 'agentMessage' || typeof item.text !== 'string') return text;
  context.onActivity(activity.writing());
  if (item.phase === 'commentary') {
    context.onPost(item.text);
    return text;
  }
  if (text) context.onPost(text);
  return item.text;
}

/** 実行中の利用枠の知らせ（スレッドに属さない）を、受け取るプロバイダーにだけ渡す */
function rateLimitUpdate(msg: Item, params: Item, provider: CodexProvider): void {
  if (msg.method === 'account/rateLimits/updated') provider.onRateLimits?.(params);
}

export async function finishChat(
  server: AppServer,
  threadId: string,
  turnId: string,
  request: RunRequest,
  context: RunContext,
  provider: CodexProvider,
): Promise<string> {
  const seen = new Set<string>();
  let text = '';
  for (;;) {
    context.signal.throwIfAborted();
    const msg = await server.next();
    const p = msg.params;
    if (!object(p)) throw incompatible();
    if (msg.id !== undefined) {
      if (!isToolCallback(msg.method, p, threadId, turnId)) throw incompatible();
      await toolReply(server, msg, request, context, seen);
      continue;
    }
    rateLimitUpdate(msg, p, provider);
    if (p.threadId !== threadId) continue;
    if (msg.method === 'turn/completed' && completedTurn(p.turn, turnId, provider)) return text;
    if (p.turnId !== turnId) continue;
    if (msg.method === 'thread/tokenUsage/updated') reportUsage(p, context);
    if (msg.method === 'item/started') reportCommand(p.item, context);
    if (msg.method === 'item/completed') text = completedMessage(p.item, text, context);
  }
}
