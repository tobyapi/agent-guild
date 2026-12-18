// ACP のテストで使う部品: 偽のエージェント（node で動かす）と、起動した子プロセスが終わるのを待つ仕掛け。
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach } from 'vitest';

/**
 * 偽の ACP エージェント。引数 mode で道具の呼び出し（tool）・秘密の出力（secret）・未ログイン（signedout）・
 * 認証の拒否（badauth）・置き換えたシステムプロンプトへの警告（warn）を試す。
 * 認証方式は環境変数 FAKE_METHODS（カンマ区切り）で申告する。FAKE_LOG があれば、受けた要求の名前を1行ずつ書く。
 * GROK_HOME があれば、grok と同じく作業場所ごとの発言の履歴を書く。session/new の _meta は本文に添えて返す
 */
export const FAKE_ACP_AGENT = String.raw`
const mode = process.argv[2];
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const send = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const fail = (m, code, message) => send({ jsonrpc: '2.0', id: m.id, error: { code, message } });
const methods = (process.env.FAKE_METHODS || 'fake-key').split(',').map((id) => ({ id }));
const models = { availableModels: [{ modelId: 'alpha-high', name: 'Alpha (High)' }, { modelId: 'alpha-low', name: 'Alpha (Low)' }, { modelId: 'beta', name: 'Beta' }], currentModelId: 'alpha-high' };
let permission = null;
let authenticated = null;
let session = null;
const remember = (cwd) => {
  if (!process.env.GROK_HOME) return;
  const dir = path.join(process.env.GROK_HOME, 'sessions', encodeURIComponent(cwd));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'prompt_history.jsonl'), '{}\n');
};
const prompt = (m) => {
  const update = (u) => send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's1', update: u } });
  if (mode === 'tool') update({ sessionUpdate: 'tool_call', toolCallId: 't', kind: 'execute' });
  if (mode === 'secret') process.stdout.write('leak ' + process.env.FAKE_SECRET + '\n');
  remember(session.cwd);
  send({ jsonrpc: '2.0', id: 99, method: 'session/request_permission', params: { options: [{ optionId: 'a', kind: 'allow_once' }] } });
  setTimeout(() => {
    const echo = { permission, authenticated, ...(session._meta ? { sessionMeta: session._meta } : {}) };
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'こんにちは' } });
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: JSON.stringify(echo) } });
    send({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn', usage: { inputTokens: 12, outputTokens: 3 } } });
  }, 50);
};
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.id === 99) { permission = m.result; return; }
  if (process.env.FAKE_LOG && m.method) fs.appendFileSync(process.env.FAKE_LOG, m.method + '\n');
  if (m.method === 'initialize') send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: 1, authMethods: methods } });
  else if (m.method === 'authenticate') {
    if (mode === 'badauth') return fail(m, -32000, 'Authentication failed');
    authenticated = m.params;
    send({ jsonrpc: '2.0', id: m.id, result: {} });
  } else if (m.method === 'session/new') {
    if (mode === 'signedout') return fail(m, -32000, 'Authentication required');
    session = m.params;
    if (mode === 'warn' && session._meta) process.stderr.write('warning: replaced system prompt does not apply to alpha-high\n');
    send({ jsonrpc: '2.0', id: m.id, result: { sessionId: 's1', models, configOptions: [{ id: 'model', currentValue: 'other' }], _meta: { antigravity: { tier: { name: 'Fake Tier' } } } } });
  }
  else if (m.method === 'session/set_config_option') send({ jsonrpc: '2.0', id: m.id, result: { configOptions: [{ id: 'model', currentValue: mode === 'nomodel' ? 'other' : m.params.value }] } });
  else if (m.method === 'session/prompt') prompt(m);
  else if (m.method === '_x.ai/session/delete') send({ jsonrpc: '2.0', id: m.id, result: { success: true } });
  else if (m.id !== undefined) fail(m, -32601, 'Method not found');
});
`;

/**
 * 起動した子プロセスが終わるのを待ってから一時フォルダを消す（Windows では kill の直後も子が cwd を保持する）。
 * vi.mock('node:child_process', …) の中から trackSpawns を使い、テストのファイルごとに useTempRoot を呼ぶ
 */
export function trackSpawns<T extends typeof import('node:child_process')>(cp: T, closures: Promise<void>[]): T {
  return {
    ...cp,
    spawn(...args: Parameters<T['spawn']>) {
      const child = (cp.spawn as (...spawnArgs: unknown[]) => ReturnType<T['spawn']>)(...args);
      closures.push(new Promise<void>((resolve) => child.once('close', () => resolve())));
      return child;
    },
  };
}

/** テストごとの一時フォルダ（root.path）。終わったら子プロセスの終了を待って消す */
export function useTempRoot(closures: Promise<void>[]): { path: string; script: (source: string) => Promise<string> } {
  const root = {
    path: '',
    async script(source: string): Promise<string> {
      const file = join(root.path, 'fake-agent.cjs');
      await writeFile(file, source);
      return file;
    },
  };
  beforeEach(async () => {
    root.path = await mkdtemp(join(tmpdir(), 'guild-acp-'));
  });
  afterEach(async () => {
    await Promise.all(closures.splice(0));
    await rm(root.path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  return root;
}
