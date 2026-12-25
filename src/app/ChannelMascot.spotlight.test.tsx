// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setActivity } from '@/features/runtime';
import { setMascotEnabled, setMascotSpotlight } from '@/features/settings';
import type { AgentActivity, Expressiveness, ExpressionSlot, Message } from '@/shared/types/domain';
import { ChannelMascot } from './ChannelMascot';
import { AFTERGLOW_MS, MIN_DWELL_MS } from './spotlight';
import { forgetSpeeches, noteSpeech } from './spotlightSpeech';

const mocks = vi.hoisted(() => {
  const level: { current: Expressiveness } = { current: 'standard' };
  return { level, focusImage: 'data:image/png;base64,Zm9jdXM=' };
});

vi.mock('@/features/agents', async (importOriginal) => {
  const agents = [
    { id: 'hal', name: 'ハル', avatar: '🦊', deletedAt: null },
    { id: 'gear', name: 'ギア', avatar: '⚙️', deletedAt: null },
  ];
  // ギアだけが「集中」の表情の絵を持つ
  const images: Record<string, Partial<Record<ExpressionSlot, string>>> = { gear: { focus: mocks.focusImage } };
  return {
    ...(await importOriginal<typeof import('@/features/agents')>()),
    useActiveAgents: () => agents,
    useAgentExpression: (agentId: string | null, slot: ExpressionSlot | null) =>
      agentId === null || slot === null ? undefined : images[agentId]?.[slot],
  };
});
vi.mock('@/features/runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/runtime')>()),
  useExpressiveness: () => mocks.level.current,
}));

const channel = {
  id: 'here',
  name: 'Here',
  topic: '',
  icon: '',
  isLobby: false,
  memberIds: [],
  createdAt: 0,
  roles: [],
};
const other = { ...channel, id: 'elsewhere', name: 'Elsewhere' };

const hal: AgentActivity = { agentId: 'hal', channelId: channel.id, detail: '考え中…' };
const gear: AgentActivity = { agentId: 'gear', channelId: channel.id, detail: 'Web検索: Unity URP' };

const speech = (authorId: string, content: string): Message => ({
  id: 'm1',
  seq: 1,
  channelId: channel.id,
  authorId,
  content,
  attachments: [],
  kind: 'chat',
  mentions: [],
  replyToId: null,
  rootId: 'm1',
  depth: 1,
  delegationId: null,
  createdAt: 1,
});

const act$ = (activities: AgentActivity[]) =>
  act(() => {
    setActivity({ activities, queues: [] });
  });
const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

function renderMascot() {
  const view = render(<ChannelMascot channel={channel} />);
  const scene = () => view.container.querySelector<HTMLElement>('[data-mascot-state]');
  // 場面 → マスコットの枠 → 絵の台 → 絵（と印）
  const stage = () => scene()?.firstElementChild?.firstElementChild;
  return {
    view,
    phase: () => scene()?.dataset.spotlight,
    shown: () => stage()?.textContent,
    image: () => stage()?.querySelector('img')?.getAttribute('src') ?? null,
    badge: () => scene()?.querySelector('[data-mascot-badge]')?.textContent ?? null,
    animated: () => stage()?.firstElementChild?.hasAttribute('class'),
    calm: () => scene()?.hasAttribute('data-calm'),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.level.current = 'standard';
  setMascotEnabled(true);
  setMascotSpotlight(true);
});

afterEach(() => {
  cleanup();
  setActivity({ activities: [], queues: [] });
  setMascotSpotlight(false);
  setMascotEnabled(false);
  forgetSpeeches();
  vi.useRealTimers();
});

it('動いている仲間を表情つきで映し、終えたら余韻のあと、いつものマスコットへ戻る', () => {
  const mascot = renderMascot();
  expect(mascot.phase()).toBe('idle');
  expect(mascot.shown()).toBe('🦉');

  act$([hal]);
  expect(mascot.phase()).toBe('thinking');
  // 表情の絵がなければ、通常の顔に印を重ねる
  expect(mascot.shown()).toBe('🦊💭');
  expect(mascot.badge()).toBe('💭');
  expect(mascot.animated()).toBe(true);
  expect(mascot.calm()).toBe(false);

  // あとから動きはじめた仲間へは、十分に見せてから替える
  act$([hal, gear]);
  expect(mascot.shown()).toBe('🦊💭');
  advance(MIN_DWELL_MS);
  expect(mascot.phase()).toBe('working');
  expect(mascot.image()).toBe(mocks.focusImage);
  expect(mascot.badge()).toBeNull();

  // 終えたら、その動作の発言の気分（閃き）で余韻を見せ、まだ動いている仲間へ戻る
  noteSpeech(speech('gear', '直しました。:emote[原因が分かりました]{mood=eureka}'));
  act$([hal]);
  expect(mascot.phase()).toBe('afterglow');
  expect(mascot.shown()).toBe('⚙️💡');
  advance(AFTERGLOW_MS);
  expect(mascot.phase()).toBe('thinking');
  expect(mascot.shown()).toBe('🦊💭');

  // 発言せずに終えたら通常の顔で余韻を見せ、待機へ戻る
  act$([]);
  expect(mascot.phase()).toBe('afterglow');
  expect(mascot.shown()).toBe('🦊');
  advance(AFTERGLOW_MS);
  expect(mascot.phase()).toBe('idle');
  expect(mascot.shown()).toBe('🦉');
});

it('ほかのチャンネルの仲間は映さず、チャンネルを替えたら、そのチャンネルの動作から映し直す', () => {
  const mascot = renderMascot();
  act$([{ ...gear, channelId: other.id }]);
  expect(mascot.phase()).toBe('idle');

  act$([hal, { ...gear, channelId: other.id }]);
  expect(mascot.shown()).toBe('🦊💭');
  // 替えた先では、前のチャンネルの仲間（の余韻）を見せず、そのチャンネルで動いている仲間をすぐ映す
  mascot.view.rerender(<ChannelMascot channel={other} />);
  expect(mascot.phase()).toBe('working');
  expect(mascot.image()).toBe(mocks.focusImage);
  act$([hal]);
  expect(mascot.phase()).toBe('afterglow');
  expect(mascot.shown()).toBe('⚙️');
});

it('静寂では、表情・印・現れる動き・余韻を使わず、動いている仲間の通常の顔だけを映す', () => {
  mocks.level.current = 'quiet';
  const mascot = renderMascot();
  act$([gear]);
  expect(mascot.phase()).toBe('working');
  expect(mascot.shown()).toBe('⚙️');
  expect(mascot.image()).toBeNull();
  expect(mascot.badge()).toBeNull();
  expect(mascot.animated()).toBe(false);
  expect(mascot.calm()).toBe(true);

  noteSpeech(speech('gear', ':emote[できた]{mood=joy}'));
  act$([]);
  expect(mascot.phase()).toBe('idle');
  expect(mascot.shown()).toBe('🦉');
});

it('スポットライト連動がオフなら、だれが動いていても、いつものマスコットのまま（静寂なら揺らさない）', () => {
  setMascotSpotlight(false);
  const mascot = renderMascot();
  act$([hal]);
  expect(mascot.phase()).toBeUndefined();
  expect(mascot.shown()).toBe('🦉');
  expect(mascot.badge()).toBeNull();
  expect(mascot.calm()).toBe(false);
  mascot.view.unmount();

  mocks.level.current = 'quiet';
  const quiet = renderMascot();
  expect(quiet.calm()).toBe(true);
  expect(quiet.shown()).toBe('🦉');
});
