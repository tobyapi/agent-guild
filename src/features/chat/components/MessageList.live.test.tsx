// @vitest-environment jsdom
import { env } from 'node:process';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyAgentsSnapshot } from '@/features/agents';
import { applyChannelsSnapshot, selectChannel, useActiveChannel } from '@/features/channels';
import { createSeedState } from '@/shared/api/mock/seed';
import { chatApi } from '../api';
import { useDelegationStore } from '../delegationStore';
import { message } from '../model/choiceFixtures.test-support';
import { receiveMessage, useChatStore } from '../store';
import { MessageList } from './MessageList';

const seed = createSeedState(0, null, false);
const agent = { ...seed.agents[0]!, id: 'agent-a' };
const channel = { ...seed.channels[0]!, id: 'c', memberIds: ['me', agent.id] };
const make = (seq: number) => message({ seq, content: '発言' + seq, createdAt: seq * 1000 });

function ActiveLog() {
  const active = useActiveChannel();
  return active && <MessageList channel={active} />;
}

beforeEach(() => {
  applyAgentsSnapshot([agent], []);
  applyChannelsSnapshot([channel, { ...channel, id: 'b' }]);
  useDelegationStore.setState({ loaded: { c: true, b: true } });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  applyChannelsSnapshot([]);
  applyAgentsSnapshot([], []);
  useDelegationStore.setState({ loaded: {}, byId: {} });
});

function returnToChannel(kind: 'chat' | 'system') {
  const log = { status: 'ready' as const, hasMore: false, loadingOlder: false, liveAfterSeq: 50 };
  const messages = Array.from({ length: 50 }, (_, i) => make(i + 1));
  useChatStore.setState({ logs: { c: { ...log, messages }, b: { ...log, messages: [] } } });
  render(<ActiveLog />);
  act(() => selectChannel('b'));
  act(() => {
    for (let seq = 51; seq <= 150; seq++) receiveMessage({ ...make(seq), kind });
  });
  act(() => selectChannel('c'));
  const content = screen.getByRole('log');
  const scroller = content.parentElement!;
  Object.defineProperties(scroller, {
    clientHeight: { value: 320 },
    scrollHeight: { get: () => (useChatStore.getState().logs.c!.messages.length + 1) * 64 },
  });
  vi.spyOn(content.firstElementChild!, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(0, -scroller.scrollTop, 320, 0),
  );
  return (position: 'older' | 'bottom') => {
    scroller.scrollTop = position === 'older' ? 50 * 64 : scroller.scrollHeight - scroller.clientHeight;
    fireEvent.scroll(scroller);
  };
}

function expectLive(seq: number, live: boolean, kind: 'chat' | 'system') {
  const text = screen.getByText('発言' + seq);
  expect.soft(text.closest('[data-row]')!.getAttribute('aria-live')).toBe(live ? null : 'off');
  if (kind === 'chat') expect.soft(text.closest('article')!.hasAttribute('data-live')).toBe(live);
}

it('初めて開いた後に取得した初回ページと、その後の新着を区別する', async () => {
  vi.spyOn(chatApi, 'list').mockResolvedValue([make(1)]);
  render(<ActiveLog />);
  await screen.findByText('発言1');
  expectLive(1, false, 'chat');
  act(() => receiveMessage(make(2)));
  expectLive(2, true, 'chat');
});

it('タイムゾーン変更後の最初の新着で、開いたままの一覧の区切り・見出し・時刻がそろう', () => {
  const original = env.TZ;
  try {
    env.TZ = 'Asia/Tokyo';
    const start = Date.parse('2026-01-01T14:59:00Z');
    const at = (seq: number, minutes: number) => ({ ...make(seq), createdAt: start + minutes * 60_000 });
    const messages = [at(1, 0), at(2, 2)];
    const log = { messages, status: 'ready' as const, hasMore: false, loadingOlder: false, liveAfterSeq: 2 };
    useChatStore.setState({ logs: { c: log } });
    render(<ActiveLog />);
    const list = screen.getByRole('log');
    const times = () => Array.from(list.querySelectorAll('time'), (el) => el.textContent);
    expect(list.querySelectorAll('[data-row] > p')).toHaveLength(2);
    expect(list.querySelectorAll('article[data-head]')).toHaveLength(2);
    expect(times()[0]).toBe('23:59');
    env.TZ = 'UTC';
    act(() => receiveMessage(at(3, 3)));
    expect(list.querySelectorAll('[data-row] > p')).toHaveLength(1);
    expect(list.querySelectorAll('article[data-head]')).toHaveLength(1);
    expect(times()).toEqual(['14:59', '15:01', '15:02']);
    expectLive(3, true, 'chat');
  } finally {
    if (original === undefined) delete env.TZ;
    else env.TZ = original;
  }
});

it.each(['chat', 'system'] as const)('別室で受けた発言は戻った直後も遡ったときも履歴として扱う（%s）', (kind) => {
  const move = returnToChannel(kind);
  expect(screen.queryByText('発言51')).toBeNull();
  expectLive(150, false, kind);
  move('older');
  expectLive(51, false, kind);
});

it.each(['chat', 'system'] as const)('戻ってから届いた発言だけを初回の表示で新着にする（%s）', (kind) => {
  const move = returnToChannel(kind);
  act(() => receiveMessage({ ...make(151), kind }));
  expectLive(151, true, kind);
  move('bottom');
  move('older');
  expect(screen.queryByText('発言151')).toBeNull();
  move('bottom');
  expectLive(151, false, kind);
});
