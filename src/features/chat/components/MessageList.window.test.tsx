// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyAgentsSnapshot } from '@/features/agents';
import { createSeedState } from '@/shared/api/mock/seed';
import { applyLanguage } from '@/shared/i18n';
import type { Message } from '@/shared/types/domain';
import { chatApi } from '../api';
import { useDelegationStore } from '../delegationStore';
import { isJumping, jumpToMessage, useJumpStore } from '../jump';
import { message, proposal } from '../model/choiceFixtures.test-support';
import { receiveMessage, useChatStore } from '../store';
import { MessageList } from './MessageList';

const seed = createSeedState(0, null, false);
const agent = { ...seed.agents[0]!, id: 'agent-a', name: 'ハル' };
const channel = { ...seed.channels[0]!, id: 'c', memberIds: ['me', agent.id] };
const make = (seq: number) => message({ id: 'row-' + seq, seq, content: '発言' + seq, createdAt: seq * 1000 });
const row = (seq: number) => document.getElementById('message-row-' + seq);
const articles = () => Array.from(screen.getByRole('log').querySelectorAll('article'));
const intoView = vi.fn();
function show(change?: (rows: Message[]) => void) {
  const rows = Array.from({ length: 200 }, (_, i) => make(i + 1));
  change?.(rows);
  const log = { messages: rows, status: 'ready' as const, hasMore: true, loadingOlder: false, liveAfterSeq: 200 };
  useChatStore.setState({ logs: { c: log } });
  render(<MessageList channel={channel} />);
  const scroller = screen.getByRole('log').parentElement!;
  Object.defineProperties(scroller, {
    clientHeight: { value: 320 },
    scrollHeight: { get: () => (useChatStore.getState().logs.c!.messages.length + 1) * 64 },
  });
  return scroller;
}

function move(scroller: HTMLElement, top: number) {
  scroller.scrollTop = top;
  fireEvent.scroll(scroller);
}

beforeEach(() => {
  applyLanguage('ja');
  applyAgentsSnapshot([agent], []);
  useDelegationStore.setState({ loaded: { c: true } });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const top = this.parentElement?.getAttribute('role') === 'log' ? -this.parentElement.parentElement!.scrollTop : 0;
    return new DOMRect(0, top, 320, this.hasAttribute('data-row') ? Number(this.dataset.height ?? 64) : 0);
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: intoView });
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
  useChatStore.setState({ logs: {} });
  useJumpStore.setState({ highlight: null, target: null, queuedJump: null });
  useDelegationStore.setState({ loaded: {}, byId: {} });
  applyAgentsSnapshot([], []);
  intoView.mockClear();
});

it('同じ人の長いまとまりを行ごとに区切り、表示範囲の先頭を見出しに変えない', () => {
  const sc = show();
  expect(row(200)).not.toBeNull();
  expect(row(10)).toBeNull();
  move(sc, 64 * 90);
  const ids = articles().map((el) => Number(el.id.slice('message-row-'.length)));
  expect(ids.length).toBeLessThan(30);
  expect(ids).toContain(90);
  expect(ids).toEqual([...ids].sort((a, b) => a - b));
  expect(articles().some((el) => el.hasAttribute('data-head'))).toBe(false);
  expect(row(90)?.textContent).toContain('発言90');
  expect(row(200)).toBeNull();
});

it('日付またぎとシステム発言でまとまりが切れ、遡って戻っても同じ順に並ぶ', () => {
  const sc = show((rows) => {
    for (const m of rows.slice(90)) m.createdAt += 86400000;
    rows[92]!.kind = 'system';
  });
  move(sc, 64 * 90);
  const order = () => Array.from(screen.getByRole('log').querySelectorAll('[data-row]')).map((el) => el.textContent);
  const original = order();
  expect(row(90)?.hasAttribute('data-head')).toBe(false);
  expect(row(91)?.hasAttribute('data-head')).toBe(true);
  expect(row(93)).toBeNull();
  expect(original.some((t) => t?.includes('発言93'))).toBe(true);
  expect(row(94)?.hasAttribute('data-head')).toBe(true);
  move(sc, 64 * 157);
  move(sc, 64 * 90);
  expect(order()).toEqual(original);
});

it('画面外の発言に移り、操作中の行はスクロール後も元の位置に残す', () => {
  const sc = show((rows) => {
    rows[199]!.content = proposal();
  });
  const button = row(200)!.querySelector('button')!;
  act(() => button.focus());
  act(() => jumpToMessage('row-10'));
  expect(row(10)?.dataset.highlight).toBe('on');
  expect(intoView).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' });
  expect(isJumping(sc)).toBe(true);
  fireEvent.wheel(sc);
  expect(isJumping(sc)).toBe(false);
  move(sc, 640);
  expect(document.activeElement).toBe(button);
  expect(articles().at(-1)).toBe(row(200));
  act(() => button.blur());
  expect(row(200)).toBeNull();
  act(() => void vi.advanceTimersByTime(700));
  expect(row(10)?.dataset.highlight).toBe('fade');
  act(() => void vi.advanceTimersByTime(700));
  expect(row(10)?.dataset.highlight).toBeUndefined();
});

it('別室宛ては待ち、選択肢への移動先を表示してからスクロールする', () => {
  show((rows) => {
    rows[9]!.content = proposal();
  });
  const queuedJump = { messageId: 'row-10', channelId: 'elsewhere' };
  act(() => useJumpStore.setState({ queuedJump }));
  expect(row(10)).toBeNull();
  act(() => useJumpStore.setState({ queuedJump: { ...queuedJump, channelId: 'c' } }));
  expect(row(10)?.querySelector('[role=group]')).not.toBeNull();
  expect(intoView.mock.instances[0]).toBe(row(10));
  expect(useJumpStore.getState().queuedJump).toBeNull();
});

it('読み込んでいない発言への移動で別の行を光らせない', () => {
  show();
  act(() => jumpToMessage('missing'));
  expect(intoView).not.toHaveBeenCalled();
  expect(useJumpStore.getState().highlight).toBeNull();
});

it.each(['chat', 'system'] as const)('窓を出た新着を戻しても登場と通知を繰り返さない（%s）', (kind) => {
  const sc = show();
  const ariaLive = () => screen.getByText('発言201').closest('[data-row]')!.getAttribute('aria-live');
  move(sc, 64 * 90);
  act(() => receiveMessage({ ...make(201), kind }));
  expect(ariaLive()).toBeNull();
  if (kind === 'chat') expect(row(201)!.hasAttribute('data-live')).toBe(true);
  act(() => receiveMessage(make(202)));
  expect(screen.queryByText('発言201')).toBeNull();
  move(sc, sc.scrollHeight - sc.clientHeight);
  expect(ariaLive()).toBe('off');
  if (kind === 'chat') expect(row(201)!.hasAttribute('data-live')).toBe(false);
});

it.each([47, 48])('末尾から%dpxでの新着追従と自分の発言による復帰', (gap) => {
  const sc = show();
  const original = sc.scrollHeight - sc.clientHeight - gap;
  move(sc, original);
  act(() => receiveMessage(make(201)));
  expect(sc.scrollTop).toBe(gap === 47 ? sc.scrollHeight : original);
  expect(!!screen.queryByText('新しいメッセージ')).toBe(gap === 48);
  move(sc, 640);
  act(() => receiveMessage({ ...make(202), authorId: 'me' }));
  expect(sc.scrollTop).toBe(sc.scrollHeight);
});

it('先頭から160pxでは取得せず、159pxで過去の履歴を追加して閲覧位置を保つ', async () => {
  const load = vi.spyOn(chatApi, 'list').mockResolvedValue([{ ...make(0), id: 'older' }]);
  const sc = show();
  move(sc, 160);
  expect(load).not.toHaveBeenCalled();
  await act(async () => {
    move(sc, 159);
    await Promise.resolve();
  });
  expect(load).toHaveBeenCalledOnce();
  expect(sc.scrollTop).toBe(159 + 64);
});

it('画像が後から届くと閲覧中の行より前の増分だけを補正し、同じ高さに二度反応しない', () => {
  let resize: () => void;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(run: () => void) {
        resize = run;
      }
      observe() {}
      disconnect() {}
    },
  );
  const sc = show();
  move(sc, 64 * 90);
  const above = row(88)!.parentElement!;
  const below = row(92)!.parentElement!;
  above.dataset.height = '196';
  below.dataset.height = '345';
  act(() => resize());
  expect(sc.scrollTop).toBe(64 * 90 + 132);
  act(() => resize());
  expect(sc.scrollTop).toBe(64 * 90 + 132);
  above.dataset.height = '64';
  act(() => resize());
  expect(sc.scrollTop).toBe(64 * 90);
});

it('動きの軽減時は対象まで直ちに移る', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  show();
  act(() => jumpToMessage('row-12'));
  expect(intoView).toHaveBeenCalledWith({ block: 'center', behavior: 'auto' });
});
