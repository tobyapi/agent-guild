import { describe, expect, it } from 'vitest';
import { HUMAN_ID } from '@/shared/types/domain';
import type { Message } from '@/shared/types/domain';
import { MOCK_BACKENDS } from '../seedCatalog';
import { createSeedState } from '../seed';
import { SEED_IDS } from '../seedIds';
import { mergeJobs, pushJob } from './lanes';
import { noResponder } from '../notices';
import { defaultResponder, routeAgentReply, routeHumanMessage } from './routing';
import type { MockJob, RoutingContext } from './routing';

const state = createSeedState(0, null, true);
const lobby = state.channels[0]!;
const context = (overrides: Partial<RoutingContext> = {}): RoutingContext => ({
  channel: lobby,
  agents: state.agents,
  backends: MOCK_BACKENDS,
  templates: state.templates,
  ...overrides,
});

const message = (overrides: Partial<Message>): Message => ({
  id: 'm1',
  seq: 1,
  channelId: lobby.id,
  authorId: HUMAN_ID,
  content: '',
  attachments: [],
  kind: 'chat',
  mentions: [],
  replyToId: null,
  rootId: 'm1',
  depth: 0,
  delegationId: null,
  createdAt: 0,
  ...overrides,
});

const job = (overrides: Partial<MockJob>): MockJob => ({
  agentId: SEED_IDS.hal,
  channelId: lobby.id,
  mode: 'reply',
  triggers: [],
  returnTo: [],
  depth: 1,
  rootId: 'm1',
  notes: [],
  delegation: null,
  ...overrides,
});

describe('routing', () => {
  it('メンションなし: ready な lead がいれば lead の1人だけが受け、いなければ answer の段の1人が答える', () => {
    const ready = MOCK_BACKENDS.map((backend) => ({ ...backend, status: 'ready' as const }));
    const id = (ctx: RoutingContext) => defaultResponder(ctx)?.id;
    expect(id(context({ backends: ready }))).toBe(SEED_IDS.kaname);
    // カナメ（codex）の準備ができていなければ、answer の段に下りる
    expect(id(context())).toBe(SEED_IDS.hal);
    const noLead = { ...lobby, memberIds: lobby.memberIds.filter((member) => member !== SEED_IDS.kaname) };
    expect(id(context({ channel: noLead, backends: ready }))).toBe(SEED_IDS.hal);
    expect(routeHumanMessage(message({}), context({ channel: noLead, backends: ready }))).toHaveLength(1);
  });

  it('メンションなし: 人間に直接返した記録が新しい人を選び、失敗・相談の返事・自発活動は数えない', () => {
    const ready = MOCK_BACKENDS.map((backend) => ({ ...backend, status: 'ready' as const }));
    const noLead = { ...lobby, memberIds: lobby.memberIds.filter((member) => member !== SEED_IDS.kaname) };
    const human = message({ id: 'h1', seq: 1 });
    const answered = message({ id: 'r1', seq: 2, authorId: SEED_IDS.sora, replyToId: 'h1' });
    const consulted = message({ id: 'r2', seq: 3, authorId: SEED_IDS.hal, replyToId: 'r1' });
    const autonomous = message({ id: 'r3', seq: 4, authorId: SEED_IDS.hal, kind: 'autonomous' });
    const messages = [human, answered, consulted, autonomous];
    const id = (list: Message[]) => defaultResponder(context({ channel: noLead, backends: ready, messages: list }))?.id;
    expect(id(messages)).toBe(SEED_IDS.sora);
    // ソラの最新の直接の返事が失敗なら飛ばす
    const failed = message({ id: 'r4', seq: 5, authorId: SEED_IDS.sora, kind: 'error', replyToId: 'h1' });
    expect(id([...messages, failed])).toBe(SEED_IDS.hal);
    // ソラが ready でなければ次の人
    expect(defaultResponder(context({ channel: noLead, messages }))?.id).toBe(SEED_IDS.hal);
  });

  it('メンションなし: lead も answer もいなければ fallback の1人、ignore は答えない', () => {
    const noAnswer = { ...lobby, memberIds: [HUMAN_ID, SEED_IDS.sora, SEED_IDS.logica] };
    expect(defaultResponder(context({ channel: noAnswer }))?.id).toBe(SEED_IDS.logica);
    // 段はチャンネルの役割の行で決まる（役割なしの人は、行のスイッチの保存値が残っていても答えない）
    const noRole = { ...lobby, roles: lobby.roles.map((row) => ({ ...row, role: null })) };
    expect(defaultResponder(context({ channel: noRole }))).toBeUndefined();
    // 行のない人は先頭タグの役割の既定。どちらでも、本人の保存したスイッチは読まない
    const ignoring = state.agents.map((agent) => ({ ...agent, unmentioned: 'ignore' as const }));
    const expected = defaultResponder(context())?.id;
    expect(expected).toBeDefined();
    expect(defaultResponder(context({ channel: { ...lobby, roles: [] }, agents: ignoring }))?.id).toBe(expected);
    expect(defaultResponder(context({ agents: ignoring }))?.id).toBe(expected);
  });

  it('答えられる人がいなければシステム発言', () => {
    const empty = { ...lobby, memberIds: [HUMAN_ID] };
    expect(routeHumanMessage(message({}), context({ channel: empty }))).toEqual([
      { type: 'notice', content: noResponder() },
    ]);
  });

  it('人間がメンションしたチャンネル外の相手は、設定に関係なく参加させる', () => {
    const empty = { ...lobby, memberIds: [HUMAN_ID] };
    const effects = routeHumanMessage(message({ mentions: [SEED_IDS.sora] }), context({ channel: empty }));
    expect(effects.map((effect) => effect.type)).toEqual(['join', 'enqueue']);
  });

  it('エージェントの返答は、メンションの有無にかかわらず呼び出し元へ戻す（メンションは相談にしない）', () => {
    const reply = message({ id: 'r1', authorId: SEED_IDS.logica, mentions: [SEED_IDS.hal], depth: 2 });
    const effects = routeAgentReply(reply, job({ agentId: SEED_IDS.logica, returnTo: [SEED_IDS.hal] }), context());
    expect(effects).toHaveLength(1);
    expect(effects[0]).toMatchObject({ type: 'enqueue', job: { agentId: SEED_IDS.hal, mode: 'return', depth: 3 } });
  });

  it('チャンネル外の相手への相談: consultable なら参加させて頼み、そうでなければ届かない旨を知らせる', () => {
    const outside = { ...lobby, memberIds: [HUMAN_ID, SEED_IDS.hal] };
    const reply = message({ authorId: SEED_IDS.hal, mentions: [SEED_IDS.sora, SEED_IDS.logica] });
    const effects = routeAgentReply(reply, job({}), context({ channel: outside }));
    expect(effects.slice(0, 2)).toEqual([
      { type: 'notice', content: 'ソラ はこのチャンネルにいないため、メッセージは届きませんでした' },
      { type: 'join', agentId: SEED_IDS.logica },
    ]);
    expect(effects[2]).toMatchObject({ type: 'enqueue', job: { agentId: SEED_IDS.logica, returnTo: [SEED_IDS.hal] } });
    expect(effects).toHaveLength(3);
  });
});

describe('lanes', () => {
  it('同じエージェントの待機ジョブは1件にまとめる', () => {
    const first = job({ mode: 'return', triggers: [message({ id: 'a' })], returnTo: ['x'], depth: 2 });
    const second = job({ mode: 'reply', triggers: [message({ id: 'b' })], returnTo: ['y'], depth: 4 });
    const merged = mergeJobs(first, second);
    expect(merged).toMatchObject({ mode: 'reply', returnTo: ['x', 'y'], depth: 4 });
    expect(merged.triggers.map((trigger) => trigger.id)).toEqual(['a', 'b']);
    expect(pushJob([first], second)).toHaveLength(1);
    expect(pushJob([first], job({ agentId: SEED_IDS.sora }))).toHaveLength(2);
  });
});
