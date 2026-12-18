// モックの人格まわり: 容量ゲージ・実声テスト・表現の豊かさ・表情の差分・人間のリアクション。
import { beforeEach, describe, expect, it } from 'vitest';
import { defaultPersona } from '@/shared/lib/persona';
import { HUMAN_ID } from '@/shared/types/domain';
import type { Message } from '@/shared/types/domain';
import { agentInput } from './agent.test-support';
import { createHarness } from './harness.test-support';
import type { MockHarness } from './harness.test-support';
import { SEED_IDS } from './seedIds';

let mock: MockHarness;

beforeEach(async () => {
  mock = await createHarness();
});

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('モックの人格', () => {
  it('容量ゲージは保存せずに量を返し、仕事ルールを書くと増える', async () => {
    const plain = await mock.transport.invoke('measure_agent_prompt', { input: agentInput(), agentId: null });
    const persona = { ...defaultPersona(), instructions: '必ず根拠を添える。'.repeat(20) };
    const written = await mock.transport.invoke('measure_agent_prompt', {
      input: agentInput({ persona, voice: { styles: ['mivg', 'o24l'] } }),
      agentId: SEED_IDS.hal,
    });
    expect(plain.limit).toBe(24_000);
    expect(written.persona - plain.persona).toBeGreaterThan(180);
    expect(written.used - plain.used).toBe(written.persona - plain.persona);
    const { agents } = await mock.transport.invoke('get_snapshot', {});
    expect(agents.find((agent) => agent.id === SEED_IDS.hal)?.persona.instructions).toBe('');
  });

  it('実声テストは編集中の呼称で一言返し、使えないバックエンドでは失敗する', async () => {
    const persona = {
      ...defaultPersona(),
      address: { firstPerson: 'ぼく', user: 'マスター', peers: '', catchphrase: 'だよ！' },
    };
    const line = await mock.transport.invoke('test_agent_voice', {
      input: agentInput({ name: 'ミライ', persona }),
      scene: 'greeting',
    });
    expect(line).toContain('マスター、');
    expect(line).toContain('ぼくはミライです');
    expect(line.endsWith('だよ！')).toBe(true);
    await expect(
      mock.transport.invoke('test_agent_voice', { input: agentInput({ backend: 'codex' }), scene: 'report' }),
    ).rejects.toMatchObject({ code: 'validation', field: 'backend' });
  });

  it('表現の豊かさは既定が標準で、保存した値を返す', async () => {
    expect(await mock.transport.invoke('get_expressiveness', {})).toBe('standard');
    await mock.transport.invoke('set_expressiveness', { level: 'quiet' });
    expect(await mock.transport.invoke('get_expressiveness', {})).toBe('quiet');
  });

  it('表情は1つずつ差し替え・削除でき、変化を expressions-changed で知らせる', async () => {
    const changed: string[] = [];
    await mock.transport.listen('expressions-changed', ({ agentId }) => changed.push(agentId));
    const agentId = SEED_IDS.hal;
    expect(await mock.transport.invoke('get_agent_expressions', { agentId })).toEqual({});
    const image = 'data:image/png;base64,AAAA';
    expect(await mock.transport.invoke('set_agent_expression', { agentId, slot: 'joy', image })).toEqual({
      joy: image,
    });
    await expect(
      mock.transport.invoke('set_agent_expression', { agentId, slot: 'joy', image: 'https://example.com/a.png' }),
    ).rejects.toMatchObject({ code: 'validation', field: 'image' });
    expect(await mock.transport.invoke('set_agent_expression', { agentId, slot: 'joy', image: null })).toEqual({});
    await expect(
      mock.transport.invoke('generate_agent_expressions', { agentId, backendId: 'claude' }),
    ).rejects.toMatchObject({ code: 'validation', field: 'backendId' });
    await flush();
    expect(changed).toEqual([agentId, agentId]);
  });

  it('人間のリアクションは1つの発言に1つ。付け替え・取り消しを message-updated で知らせる', async () => {
    const updates: Message[] = [];
    await mock.transport.listen('message-updated', (message) => updates.push(message));
    const [target] = await mock.transport.invoke('list_messages', {
      channelId: SEED_IDS.lobby,
      beforeSeq: null,
      limit: 1,
    });
    const messageId = target?.id ?? '';
    const react = (emoji: string | null) => mock.transport.invoke('react_to_message', { messageId, emoji });
    expect((await react('👍')).reactions).toEqual([{ actorId: HUMAN_ID, emoji: '👍', note: null }]);
    expect((await react('🎉')).reactions).toEqual([{ actorId: HUMAN_ID, emoji: '🎉', note: null }]);
    expect('reactions' in (await react(null))).toBe(false);
    await expect(react('🍣')).rejects.toMatchObject({ code: 'validation', field: 'emoji' });
    await expect(
      mock.transport.invoke('react_to_message', { messageId: 'missing', emoji: '👍' }),
    ).rejects.toMatchObject({ code: 'not_found' });
    await flush();
    expect(updates.map((message) => message.reactions?.[0]?.emoji ?? null)).toEqual(['👍', '🎉', null]);
    expect(mock.messages).toEqual([]);
  });
});
