// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AgentActivity, Message } from '@/shared/types/domain';
import { AFTERGLOW_MS, MIN_DWELL_MS } from './spotlight';
import { forgetSpeeches, noteSpeech } from './spotlightSpeech';
import { useSpotlight } from './useSpotlight';

type Activity = Pick<AgentActivity, 'agentId' | 'detail'>;

const START = 100_000;
const thinking = (agentId: string): Activity => ({ agentId, detail: '考え中…' });
const working = (agentId: string): Activity => ({ agentId, detail: 'ファイルを読んでいます: src/app.ts' });

const speech = (content: string): Message => ({
  id: 'm1',
  seq: 1,
  channelId: 'here',
  authorId: 'hal',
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

interface Props {
  channelId: string;
  activities: Activity[];
  afterglow: boolean;
}

function renderSpotlight(initialProps: Props) {
  return renderHook((props: Props) => useSpotlight(props.channelId, props.activities, props.afterglow), {
    initialProps,
  });
}

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  forgetSpeeches();
});

it('思案 → 実作業 → 完了の余韻 → 待機と進み、見送った切り替えと余韻の終わりをタイマーで進める', () => {
  const props = { channelId: 'here', afterglow: true };
  const { result, rerender } = renderSpotlight({ ...props, activities: [thinking('hal')] });
  // 最初の描画から映す（いつものマスコットを一瞬はさまない）
  expect(result.current).toEqual({ agentId: 'hal', phase: 'thinking', expression: 'thinking' });

  rerender({ ...props, activities: [working('hal')] });
  expect(result.current?.phase).toBe('thinking');
  advance(MIN_DWELL_MS);
  expect(result.current).toEqual({ agentId: 'hal', phase: 'working', expression: 'focus' });

  rerender({ ...props, activities: [] });
  expect(result.current).toEqual({ agentId: 'hal', phase: 'afterglow', expression: null });
  advance(AFTERGLOW_MS - 1);
  expect(result.current?.phase).toBe('afterglow');
  advance(1);
  expect(result.current).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it('余韻では、その動作のあいだにした発言の気分を見せる（動きはじめる前の発言は使わない）', () => {
  noteSpeech(speech(':emote[できた]{mood=eureka}'), START - 1);
  const props = { channelId: 'here', afterglow: true };
  const { result, rerender } = renderSpotlight({ ...props, activities: [working('hal')] });
  rerender({ ...props, activities: [] });
  expect(result.current?.expression).toBeNull();

  advance(AFTERGLOW_MS);
  rerender({ ...props, activities: [thinking('hal')] });
  advance(500);
  noteSpeech(speech('直しました。:emote[ひらめいた]{mood=eureka}'));
  rerender({ ...props, activities: [] });
  expect(result.current).toEqual({ agentId: 'hal', phase: 'afterglow', expression: 'eureka' });
});

it('余韻を見せない設定（静寂）なら、終えたらすぐ待機へ戻り、タイマーを残さない', () => {
  const props = { channelId: 'here', afterglow: false };
  const { result, rerender } = renderSpotlight({ ...props, activities: [thinking('hal')] });
  rerender({ ...props, activities: [] });
  expect(result.current).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it('チャンネルが替わったら、前のチャンネルの仲間の余韻を見せずに待機からやり直す', () => {
  const { result, rerender } = renderSpotlight({ channelId: 'here', afterglow: true, activities: [thinking('hal')] });
  rerender({ channelId: 'elsewhere', afterglow: true, activities: [] });
  expect(result.current).toBeNull();
  rerender({ channelId: 'elsewhere', afterglow: true, activities: [thinking('gear')] });
  expect(result.current?.agentId).toBe('gear');
  expect(vi.getTimerCount()).toBe(0);
});

it('外したら、待っているタイマーを止める', () => {
  const props = { channelId: 'here', afterglow: true };
  const { rerender, unmount } = renderSpotlight({ ...props, activities: [thinking('hal')] });
  rerender({ ...props, activities: [thinking('hal'), thinking('gear')] });
  expect(vi.getTimerCount()).toBe(1);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
