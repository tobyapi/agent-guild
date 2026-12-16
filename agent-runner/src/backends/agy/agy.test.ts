// agy（Antigravity CLI）の ACP 経路: 起動の設定と、偽の ACP エージェントとのやりとり（本物の agy・Gemini は呼ばない）。
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runContext } from '../run.test-support.ts';
import { agyAdapter } from '../agy.ts';
import { TOOL_CALL_BLOCKED, runAcpTurn } from './acp.ts';
import { AGY_AGENT, agentDefinition, agyArgs, agyEnv, agyHome, prepareAgyHome } from './config.ts';

// Windows では kill の直後も偽エージェントが cwd を保持する。起動時から close を待ち受ける。
const agentClosures = vi.hoisted(() => [] as Promise<void>[]);
vi.mock('node:child_process', async (importOriginal) => {
  const cp = await importOriginal<typeof import('node:child_process')>();
  return {
    ...cp,
    spawn(...args: Parameters<typeof cp.spawn>) {
      const child = cp.spawn(...args);
      agentClosures.push(new Promise<void>((resolve) => child.once('close', () => resolve())));
      return child;
    },
  };
});

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'guild-agy-'));
});
afterEach(async () => {
  await Promise.all(agentClosures.splice(0));
  await rm(root, { recursive: true, force: true });
});

describe('起動の設定', () => {
  it('一時 HOME の下で、テレメトリ・ログ・既定のカスタマイズを切った専用エージェントとして起動する', () => {
    const paths = agyHome('/state');
    expect(paths.home).toBe(join('/state', 'agy-home'));
    expect(agyArgs(paths)).toEqual([
      'acp',
      '--disable-telemetry',
      '--log-file',
      '/dev/null',
      '--include-default-customizations=false',
      '--gemini-dir',
      join('.gemini', 'guild'),
      '--app-data-dir',
      'app-data',
      '--agent',
      AGY_AGENT,
    ]);
  });

  it('利用者の環境は継がず、キーはこの子プロセスにだけ渡す', () => {
    const env = agyEnv(agyHome('/state'), 'synthetic-key');
    expect(env).toMatchObject({
      HOME: join('/state', 'agy-home'),
      GEMINI_API_KEY: 'synthetic-key',
      AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
    });
    expect(Object.keys(env).sort()).toEqual(
      ['AGY_CLI_DISABLE_AUTO_UPDATE', 'GEMINI_API_KEY', 'HOME', 'LANG', 'NO_COLOR', 'PATH', 'SHELL', 'TMPDIR'].sort(),
    );
  });

  it('専用エージェントには道具を渡さず、人格を本文に書く', async () => {
    expect(agentDefinition('gemini-4-neon', 'あなたはハルです')).toContain('tools: []');
    expect(() => agentDefinition('bad\nmodel', '')).toThrow();
    const paths = agyHome(root);
    await prepareAgyHome(paths, 'gemini-4-neon', 'あなたはハルです');
    const file = await readFile(join(paths.geminiDir, 'config', 'agents', `${AGY_AGENT}.md`), 'utf8');
    expect(file).toContain('model: gemini-4-neon');
    expect(file).toContain('あなたはハルです');
    expect(await readFile(join(paths.home, '.gemini', 'antigravity-cli', 'settings.json'), 'utf8')).toContain('gemini');
  });

  it('道具の権限は申告しない（会話だけ）', () => {
    const info = agyAdapter.info();
    expect(Object.values(info.capabilities).every((value) => !value)).toBe(true);
    expect(info.setup.apiKey).toEqual({ envVar: 'GEMINI_API_KEY' });
  });
});

/** 偽の ACP エージェント（node で動かす）。mode で道具の呼び出し・秘密の出力を試す */
const FAKE_AGENT = String.raw`
const mode = process.argv[2];
const readline = require('node:readline');
const send = (m) => process.stdout.write(JSON.stringify(m) + '\n');
let permission = null;
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const m = JSON.parse(line);
  if (m.id === 99) { permission = m.result; return; }
  if (m.method === 'initialize') send({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: 1, authMethods: [{ id: 'gemini-api-key' }] } });
  else if (m.method === 'authenticate') send({ jsonrpc: '2.0', id: m.id, result: {} });
  else if (m.method === 'session/new') send({ jsonrpc: '2.0', id: m.id, result: { sessionId: 's1', configOptions: [{ id: 'model', currentValue: 'other' }] } });
  else if (m.method === 'session/set_config_option') send({ jsonrpc: '2.0', id: m.id, result: { configOptions: [{ id: 'model', currentValue: m.params.value }] } });
  else if (m.method === 'session/prompt') {
    const update = (u) => send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: 's1', update: u } });
    if (mode === 'tool') update({ sessionUpdate: 'tool_call', toolCallId: 't', kind: 'execute' });
    if (mode === 'secret') process.stdout.write('leak ' + process.env.GEMINI_API_KEY + '\n');
    send({ jsonrpc: '2.0', id: 99, method: 'session/request_permission', params: { options: [{ optionId: 'a', kind: 'allow_once' }] } });
    setTimeout(() => {
      update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'こんにちは' } });
      update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: JSON.stringify(permission) } });
      send({ jsonrpc: '2.0', id: m.id, result: { stopReason: 'end_turn' } });
    }, 50);
  }
});
`;

describe('ACP のやりとり（偽のエージェント）', () => {
  const turn = {
    workspace: '/w',
    authMethod: 'gemini-api-key',
    model: 'gemini-4-neon',
    prompt: 'hi',
    secret: 'SYNTH-KEY-123',
  };
  const spec = async (mode: string) => {
    const script = join(root, 'fake-agent.cjs');
    await writeFile(script, FAKE_AGENT);
    return {
      command: process.execPath,
      args: [script, mode],
      env: { PATH: process.env.PATH ?? '', GEMINI_API_KEY: turn.secret },
      cwd: root,
    };
  };

  it('認証・モデルの固定・発言をして、本文をつなげて返す。権限の問い合わせは断る', async () => {
    const context = runContext(AbortSignal.timeout(10_000));
    const text = await runAcpTurn(await spec('ok'), turn, context);
    expect(text).toBe('こんにちは{"outcome":{"outcome":"cancelled"}}');
    expect(context.onUsage).toHaveBeenCalledWith({ model: 'gemini-4-neon' });
  });

  it('道具を呼んだら止める', async () => {
    await expect(runAcpTurn(await spec('tool'), turn, runContext(AbortSignal.timeout(10_000)))).rejects.toThrow(
      TOOL_CALL_BLOCKED,
    );
  });

  it('出力にキーが出たら止める', async () => {
    await expect(runAcpTurn(await spec('secret'), turn, runContext(AbortSignal.timeout(10_000)))).rejects.toThrow(
      /秘密の値/,
    );
  });
});
