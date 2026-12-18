// @vitest-environment jsdom
// 動作中表示: 1 人 1 行（2 行まで）の灯と文言はそのまま、いまの段階の表情の小さなアバターを添える。
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyAgentsSnapshot } from '@/features/agents';
import { setActivity } from '@/features/runtime';
import { createSeedState } from '@/shared/api/mock/seed';
import { applyLanguage } from '@/shared/i18n';
import { EXPRESSION_BADGE } from '@/shared/lib/emote';
import type { AgentActivity, ExpressionSlot, Expressiveness } from '@/shared/types/domain';
import { ActivityBar } from './ActivityBar';

const mocks = vi.hoisted(() => {
  const level: { current: Expressiveness } = { current: 'standard' };
  const images: Record<string, Partial<Record<ExpressionSlot, string>>> = {};
  return { level, images };
});
vi.mock('@/features/runtime', async (original) => ({
  ...(await original<object>()),
  useExpressiveness: () => mocks.level.current,
}));
vi.mock('@/features/agents', async (original) => ({
  ...(await original<object>()),
  useAgentExpression: (agentId: string | null, slot: ExpressionSlot | null) =>
    agentId === null || slot === null ? undefined : mocks.images[agentId]?.[slot],
}));

const THINKING = 'data:image/png;base64,dGhpbms=';
const seed = createSeedState(0, null, false);
const agents = ['hal', 'gear', 'muse'].map((id, index) => ({
  ...seed.agents[0]!,
  id,
  name: ['ハル', 'ギア', 'ミューズ'][index]!,
  avatar: ['🦊', '🔧', '🎨'][index]!,
}));
const working = (agentId: string, detail: string): AgentActivity => ({ agentId, channelId: 'c', detail });

/** 見えている行（読み上げない行）ごとの、文言と顔（絵の src か、通常の顔 + 印。なければ null） */
function lines() {
  return Array.from(document.querySelectorAll('p[aria-hidden="true"]'), (line) => {
    const face = line.querySelector('img')?.getAttribute('src') ?? line.querySelector('[data-expression-badge]');
    return {
      text: (line.lastElementChild ?? line).textContent ?? '',
      face: typeof face === 'string' || face === null ? face : face.textContent,
    };
  });
}

beforeEach(() => {
  applyLanguage('ja');
  applyAgentsSnapshot(agents, []);
  mocks.level.current = 'standard';
  mocks.images = { hal: { thinking: THINKING } };
});
afterEach(() => {
  cleanup();
  act(() => setActivity({ activities: [], queues: [] }));
  applyAgentsSnapshot([], []);
});

it('考え中は思案、道具で作業中は集中の顔を、灯と名前のあいだに添える（絵がなければ印）', () => {
  act(() =>
    setActivity({ activities: [working('hal', '考え中…'), working('gear', 'Web検索: Unity URP')], queues: [] }),
  );
  render(<ActivityBar channelId="c" />);
  expect(lines()).toEqual([
    { text: 'ハル が考え中…', face: THINKING },
    { text: 'ギア が Web検索中: Unity URP', face: `🔧${EXPRESSION_BADGE.focus}` },
  ]);
  const [first] = document.querySelectorAll('p[aria-hidden="true"]');
  expect(first?.firstElementChild?.nextElementSibling?.querySelector('img')).not.toBeNull();
  expect(screen.getByText('ハル、ギア が作業中').getAttribute('aria-live')).toBe('polite');
});

it('3 人以上は 2 行まで（顔も 2 人分）、残りは「ほか N 人が作業中」', () => {
  act(() =>
    setActivity({
      activities: [working('hal', '考え中…'), working('gear', '考え中…'), working('muse', '考え中…')],
      queues: [],
    }),
  );
  render(<ActivityBar channelId="c" />);
  expect(lines()).toEqual([
    { text: 'ハル が考え中…', face: THINKING },
    { text: 'ギア が考え中…', face: `🔧${EXPRESSION_BADGE.thinking}` },
    { text: 'ほか 1 人が作業中', face: null },
  ]);
});

it('全体設定が「静寂」なら顔を添えず、灯と文言だけの今までの見た目にする', () => {
  mocks.level.current = 'quiet';
  act(() => setActivity({ activities: [working('hal', '考え中…'), working('gear', 'Web検索: x')], queues: [] }));
  render(<ActivityBar channelId="c" />);
  expect(lines()).toEqual([
    { text: 'ハル が考え中…', face: null },
    { text: 'ギア が Web検索中: x', face: null },
  ]);
  for (const line of document.querySelectorAll('p[aria-hidden="true"]')) expect(line.children).toHaveLength(2);
});

it('誰も動いていなければ何も出さない', () => {
  const view = render(<ActivityBar channelId="c" />);
  expect(lines()).toEqual([]);
  expect(view.container.textContent).toBe('');
});
