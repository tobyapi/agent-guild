// ACP の会話（偽のエージェントとのやりとり。本物の CLI は呼ばない）。
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { runContext } from '../run.test-support.ts';
import { FAKE_ACP_AGENT, trackSpawns, useTempRoot } from './acp.test-support.ts';
import { runAcpTurn, type AcpTurn } from './turn.ts';

const closures = vi.hoisted(() => [] as Promise<void>[]);
vi.mock('node:child_process', async (importOriginal) =>
  trackSpawns(await importOriginal<typeof import('node:child_process')>(), closures),
);
const root = useTempRoot(closures);

const BLOCKED = '道具は使えません';
const SECRET = 'SYNTH-KEY-123';
const turn: AcpTurn = {
  label: 'fake',
  workspace: '/w',
  authMethods: ['fake-key'],
  model: 'alpha',
  prompt: 'hi',
  secrets: [SECRET],
  toolBlocked: BLOCKED,
};

async function spec(mode: string, methods = 'fake-key') {
  return {
    command: process.execPath,
    args: [await root.script(FAKE_ACP_AGENT), mode],
    env: { PATH: process.env.PATH ?? '', FAKE_SECRET: SECRET, FAKE_METHODS: methods, FAKE_LOG: log() },
    cwd: root.path,
  };
}
const log = () => join(root.path, 'requests.log');
/** 偽のエージェントが受けた要求の名前（順に） */
const requests = async () => (await readFile(log(), 'utf8')).trim().split('\n');
const context = () => runContext(AbortSignal.timeout(10_000));

describe('ACP の会話', () => {
  it('認証・モデルの固定・発言をして、本文をつなげて返す。権限の問い合わせは断り、使用量を知らせる', async () => {
    const run = context();
    const text = await runAcpTurn(await spec('ok'), turn, run);
    expect(text.startsWith('こんにちは')).toBe(true);
    expect(JSON.parse(text.slice('こんにちは'.length))).toEqual({
      permission: { outcome: { outcome: 'cancelled' } },
      authenticated: { methodId: 'fake-key' },
    });
    expect(run.onUsage).toHaveBeenCalledWith({ model: 'alpha' });
    expect(run.onUsage).toHaveBeenCalledWith({ model: 'alpha', inputTokens: 12, outputTokens: 3 });
  });

  it('候補のうちエージェントが申告した認証方式を先頭から選び、_meta を添える', async () => {
    const meta = { headless: true };
    const preferred = { ...turn, authMethods: ['missing', 'second', 'fake-key'], authMeta: meta };
    const text = await runAcpTurn(await spec('ok', 'fake-key,second'), preferred, context());
    const echoed = JSON.parse(text.slice('こんにちは'.length)) as { authenticated: unknown };
    expect(echoed.authenticated).toEqual({ methodId: 'second', _meta: meta });
  });

  it('使える認証方式がなければ、認証の失敗にする', async () => {
    await expect(runAcpTurn(await spec('ok', 'other'), turn, context())).rejects.toMatchObject({ code: 'auth' });
  });

  it('モデルを固定しない指定なら、設定を変えず、CLI の現在のモデルを使用量に添える', async () => {
    const run = context();
    await runAcpTurn(await spec('nomodel'), { ...turn, model: null }, run);
    expect(await requests()).not.toContain('session/set_config_option');
    expect(run.onUsage).toHaveBeenCalledWith({ model: 'other', inputTokens: 12, outputTokens: 3 });
  });

  it('セッションに _meta を添え、終わったら指定の拡張メソッドでセッションを消す', async () => {
    const meta = { systemPromptOverride: 'あなたはハルです' };
    const text = await runAcpTurn(
      await spec('ok'),
      { ...turn, sessionMeta: meta, forgetSession: '_x.ai/session/delete' },
      context(),
    );
    expect(JSON.parse(text.slice('こんにちは'.length))).toMatchObject({ sessionMeta: meta });
    expect((await requests()).slice(-2)).toEqual(['session/prompt', '_x.ai/session/delete']);
  });

  it('セッションを消せなくても、会話の結果は返す。指定がなければ消さない', async () => {
    const text = await runAcpTurn(await spec('ok'), { ...turn, forgetSession: '_x.ai/unknown' }, context());
    expect(text.startsWith('こんにちは')).toBe(true);
    await runAcpTurn(await spec('ok'), turn, context());
    expect((await requests()).filter((name) => name.startsWith('_x.ai/'))).toEqual(['_x.ai/unknown']);
  });

  it('モデルを固定できなければ止める', async () => {
    await expect(runAcpTurn(await spec('nomodel'), turn, context())).rejects.toMatchObject({
      code: 'model_not_found',
    });
  });

  it('道具を呼んだら止める。止めた接続のセッションは、新しく起動したエージェントから消す', async () => {
    const forgetting = { ...turn, forgetSession: '_x.ai/session/delete' };
    await expect(runAcpTurn(await spec('tool'), forgetting, context())).rejects.toThrow(BLOCKED);
    expect((await requests()).slice(-3)).toEqual(['session/prompt', 'initialize', '_x.ai/session/delete']);
  });

  it('出力に秘密の値が出たら止める', async () => {
    await expect(runAcpTurn(await spec('secret'), turn, context())).rejects.toThrow(/秘密の値/);
  });

  it('未ログインの拒否（-32000）は認証の失敗にする', async () => {
    await expect(runAcpTurn(await spec('signedout'), turn, context())).rejects.toMatchObject({ code: 'auth' });
  });
});
