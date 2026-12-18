// モックの記憶の手帳: 手帳と黒板の読み出し・追加・編集（刻印への昇格・範囲・氷室送り）・削除・話題ごとの忘却と、memory-changed。
import { beforeEach, describe, expect, it } from 'vitest';
import input from '../../../../contracts/ipc/memory-card-input.json';
import patch from '../../../../contracts/ipc/memory-card-patch.json';
import type { MemoryCardInput, MemoryCardPatch, MemoryChanged } from '@/shared/types/domain';
import { createHarness } from './harness.test-support';
import type { MockHarness } from './harness.test-support';
import { SEED_IDS } from './seedIds';

const KEEP: MemoryCardPatch = { body: null, importance: null, class: null, kind: null, scope: null, archived: null };
const note = (overrides: Partial<MemoryCardInput> = {}): MemoryCardInput => ({
  agentId: SEED_IDS.sora,
  channelId: null,
  kind: 'episode',
  class: 'note',
  importance: 3,
  body: 'テストは変更した範囲だけを回す',
  ...overrides,
});

let mock: MockHarness;
let changes: MemoryChanged[];

beforeEach(async () => {
  mock = await createHarness();
  changes = [];
  await mock.transport.listen('memory-changed', (change) => changes.push(change));
});

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('モックの記憶の手帳', () => {
  it('手帳は本人の記憶だけ（黒板は入らない）、黒板はチャンネルごと', async () => {
    const ledger = await mock.transport.invoke('get_memory_ledger', { agentId: SEED_IDS.hal });
    expect(ledger.cards.length).toBeGreaterThan(0);
    expect(ledger.cards.every((card) => card.agentId === SEED_IDS.hal && card.kind !== 'board')).toBe(true);
    expect(ledger.cards.some((card) => card.archivedAt !== null)).toBe(true);
    expect(ledger).toMatchObject({ coreLimit: 1200, episodeLimit: 1800, boardLimit: 800 });
    const board = await mock.transport.invoke('list_board', { channelId: SEED_IDS.lobby });
    expect(board.map((card) => card.kind)).toEqual(['board', 'board']);
  });

  it('契約の実例で追加・編集でき、変化を memory-changed で知らせる', async () => {
    const added = await mock.transport.invoke('add_memory', {
      input: { ...(input as MemoryCardInput), agentId: SEED_IDS.sora, channelId: null },
    });
    expect(added).toMatchObject({ agentId: SEED_IDS.sora, recallCount: 0, archivedAt: null });
    const updated = await mock.transport.invoke('update_memory', {
      id: added.id,
      patch: { ...(patch as MemoryCardPatch), scope: null },
    });
    expect(updated.id).toBe(added.id);
    await flush();
    expect(changes).toEqual([
      { agentId: SEED_IDS.sora, channelId: null },
      { agentId: SEED_IDS.sora, channelId: null },
    ]);
  });

  it('刻印への昇格・範囲の変更・氷室送りと取り出し', async () => {
    const { id } = await mock.transport.invoke('add_memory', { input: note() });
    const update = (change: Partial<MemoryCardPatch>) =>
      mock.transport.invoke('update_memory', { id, patch: { ...KEEP, ...change } });
    expect((await update({ kind: 'core' })).kind).toBe('core');
    expect((await update({ scope: { type: 'channel', channelId: SEED_IDS.lobby } })).channelId).toBe(SEED_IDS.lobby);
    expect((await update({ scope: { type: 'global' } })).channelId).toBeNull();
    expect((await update({ archived: true })).archivedAt).not.toBeNull();
    expect((await update({ archived: false })).archivedAt).toBeNull();
    await expect(update({ kind: 'board' })).rejects.toMatchObject({ code: 'validation', field: null });
  });

  it('本文は改行なしの1〜300文字、重要度は1〜5、刻印は容量まで', async () => {
    const add = (overrides: Partial<MemoryCardInput>) =>
      mock.transport.invoke('add_memory', { input: note(overrides) });
    await expect(add({ body: '  ' })).rejects.toMatchObject({ code: 'validation', field: null });
    await expect(add({ body: '1行目\n2行目' })).rejects.toMatchObject({ code: 'validation', field: null });
    await expect(add({ body: '字'.repeat(301) })).rejects.toMatchObject({ code: 'validation', field: null });
    await expect(add({ importance: 6 })).rejects.toMatchObject({ code: 'validation', field: null });
    for (let index = 0; index < 3; index += 1) await add({ kind: 'core', body: `${index}`.padEnd(300, '字') });
    await expect(add({ kind: 'core', body: '字'.repeat(300) })).rejects.toMatchObject({
      code: 'validation',
      field: null,
    });
  });

  it('刻印の容量は、全体の刻印といちばん多いチャンネルの刻印の合計で数える（Rust と同じ）', async () => {
    const add = (overrides: Partial<MemoryCardInput>) =>
      mock.transport.invoke('add_memory', { input: note({ kind: 'core', agentId: SEED_IDS.gear, ...overrides }) });
    const other = await mock.transport.invoke('create_channel', { name: '企画', topic: '', icon: '', memberIds: [] });
    // 1枚は本文 280 文字 + 番号の分（約 8 文字）。全体 2 枚 + ロビー 2 枚で上限の手前
    await add({ body: '全'.repeat(280) });
    await add({ body: '全'.repeat(280) });
    await add({ channelId: SEED_IDS.lobby, body: 'ロ'.repeat(280) });
    await add({ channelId: SEED_IDS.lobby, body: 'ロ'.repeat(280) });
    // チャンネルごとの刻印は、別のチャンネルの分と足さない
    await add({ channelId: other.id, body: '企'.repeat(280) });
    await add({ channelId: other.id, body: '企'.repeat(60) });
    await expect(add({ channelId: SEED_IDS.lobby, body: 'ロ'.repeat(60) })).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(add({ body: '全'.repeat(60) })).rejects.toMatchObject({ code: 'validation' });
  });

  it('黒板は持ち主なしで書け、容量を超えたら古いものから消える', async () => {
    const write = (body: string) =>
      mock.transport.invoke('add_memory', {
        input: note({ agentId: null, channelId: SEED_IDS.lobby, kind: 'board', body }),
      });
    const first = await write('最初の決定'.padEnd(300, '。'));
    await write('次の決定'.padEnd(300, '。'));
    await write('最後の決定'.padEnd(300, '。'));
    const board = await mock.transport.invoke('list_board', { channelId: SEED_IDS.lobby });
    expect(board.reduce((sum, card) => sum + card.chars, 0)).toBeLessThanOrEqual(800);
    expect(board.some((card) => card.id === first.id)).toBe(false);
    expect(board.at(-1)?.body.startsWith('最後の決定')).toBe(true);
    await flush();
    expect(changes.at(-1)).toEqual({ agentId: null, channelId: SEED_IDS.lobby });
    await expect(
      mock.transport.invoke('add_memory', { input: note({ channelId: null, kind: 'board' }) }),
    ).rejects.toMatchObject({ code: 'validation', field: null });
  });

  it('1件ずつ消す・話題ごとにまとめて忘れる（黒板と他人の記憶は残す）', async () => {
    const mine = await mock.transport.invoke('add_memory', { input: note({ body: '競合の価格は来月改定' }) });
    await mock.transport.invoke('add_memory', { input: note({ agentId: SEED_IDS.gear, body: '競合の設計は古い' }) });
    await expect(
      mock.transport.invoke('forget_memory_topic', { agentId: SEED_IDS.sora, topic: '競' }),
    ).rejects.toMatchObject({ code: 'validation', field: null });
    expect(await mock.transport.invoke('forget_memory_topic', { agentId: SEED_IDS.sora, topic: '競合' })).toBe(1);
    expect(await mock.transport.invoke('forget_memory_topic', { agentId: SEED_IDS.sora, topic: '競合' })).toBe(0);
    const others = await mock.transport.invoke('get_memory_ledger', { agentId: SEED_IDS.gear });
    expect(others.cards.map((card) => card.body)).toEqual(['競合の設計は古い']);
    await expect(mock.transport.invoke('delete_memory', { id: mine.id })).rejects.toMatchObject({ code: 'not_found' });
    const [kept] = others.cards;
    expect(await mock.transport.invoke('delete_memory', { id: kept?.id ?? 0 })).toBeNull();
  });
});
