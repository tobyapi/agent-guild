// @vitest-environment jsdom
// 発言のまとまりの先頭のアバター: 本文の :emote の気分に合う表情の絵、なければ通常の顔に印を重ねる。
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EXPRESSION_BADGE } from '@/shared/lib/emote';
import type { ExpressionSlot, Expressiveness } from '@/shared/types/domain';
import type { AuthorView } from '../model/authors';
import { message } from '../model/choiceFixtures.test-support';
import { MessageAvatar } from './MessageAvatar';

const mocks = vi.hoisted(() => {
  const level: { current: Expressiveness } = { current: 'standard' };
  const images: Partial<Record<ExpressionSlot, string>> = {};
  const lookups: [string | null, ExpressionSlot | null][] = [];
  return { level, images, lookups };
});
vi.mock('@/features/runtime', () => ({ useExpressiveness: () => mocks.level.current }));
vi.mock('@/features/agents', () => ({
  useAgentExpression: (agentId: string | null, slot: ExpressionSlot | null) => {
    mocks.lookups.push([agentId, slot]);
    return slot === null ? undefined : mocks.images[slot];
  },
}));

const JOY = 'data:image/png;base64,am95';
const hal: AuthorView = {
  name: 'ハル',
  avatar: '🦊',
  color: '',
  frame: '',
  tag: null,
  backend: null,
  human: false,
  deleted: false,
};

/** 描いた顔: 出した絵（画像なら src）・重ねた印・見えている文字・行の配置用のクラスが付いたか */
function show(content: string, author: AuthorView = hal) {
  const view = render(<MessageAvatar message={message({ content })} author={author} className="head" />);
  const face = view.container.firstElementChild as HTMLElement;
  const result = {
    image: face.querySelector('img')?.getAttribute('src') ?? null,
    badge: face.hasAttribute('data-expression-badge') ? (face.lastElementChild?.textContent ?? null) : null,
    text: face.textContent,
    placed: face.classList.contains('head'),
  };
  cleanup();
  return result;
}

beforeEach(() => {
  mocks.level.current = 'standard';
  mocks.images = { joy: JOY };
  mocks.lookups = [];
});
afterEach(cleanup);

it('表情の絵があれば、気分に合う絵を出す（印は付けない）', () => {
  expect(show('できました :emote[やった]{mood=joy}')).toMatchObject({ image: JOY, badge: null, placed: true });
  expect(mocks.lookups).toContainEqual(['agent-a', 'joy']);
});

it('絵がなければ、通常の顔に表情の印を重ねる（行の配置は包みに付ける）', () => {
  expect(show(':emote[なるほど]{mood=eureka}')).toMatchObject({
    image: null,
    badge: EXPRESSION_BADGE.eureka,
    text: `🦊${EXPRESSION_BADGE.eureka}`,
    placed: true,
  });
  expect(show(':emote[うーん]{mood=hesitate}').badge).toBe(EXPRESSION_BADGE.confused);
  expect(show(':emote[ふう]{mood=sigh}').badge).toBe(EXPRESSION_BADGE.confused);
  expect(show(':emote[よし]{mood=serious}').badge).toBe(EXPRESSION_BADGE.focus);
});

it('気分なし・ささやき・壊れた書き方では、表情を探さず通常の顔のまま', () => {
  for (const content of ['ふつうの返事', ':emote[そっと]{mood=whisper}', ':emote[おや]{mood=angry}']) {
    expect(show(content)).toEqual({ image: null, badge: null, text: '🦊', placed: true });
  }
  expect(mocks.lookups).toEqual([]);
});

it('人間・削除済みのエージェントは、気分があっても通常の顔のまま', () => {
  const me: AuthorView = { ...hal, name: 'ソラ', avatar: '🌸', human: true };
  expect(show(':emote[やった]{mood=joy}', me)).toEqual({ image: null, badge: null, text: '🌸', placed: true });
  expect(show(':emote[やった]{mood=joy}', { ...hal, deleted: true })).toMatchObject({ image: null, badge: null });
  expect(mocks.lookups).toEqual([]);
});

it('全体設定が「静寂」なら、絵も印も出さず、表情を読み込まない', () => {
  mocks.level.current = 'quiet';
  expect(show(':emote[やった]{mood=joy}')).toEqual({ image: null, badge: null, text: '🦊', placed: true });
  expect(mocks.lookups.every(([, slot]) => slot === null)).toBe(true);
});
