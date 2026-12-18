// @vitest-environment jsdom
// 一覧の中のリアクション: message-updated で札が付く・外れる（行は作り直さない）、バーから付けるとすぐに直る。
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyAgentsSnapshot } from '@/features/agents';
import { applyProfileSnapshot } from '@/features/profile';
import { createSeedState } from '@/shared/api/mock/seed';
import { applyLanguage } from '@/shared/i18n';
import { HUMAN_ID } from '@/shared/types/domain';
import type { Message } from '@/shared/types/domain';
import { chatApi } from '../api';
import { useDelegationStore } from '../delegationStore';
import { messageElementId } from '../jump';
import { message } from '../model/choiceFixtures.test-support';
import { receiveMessageUpdate, useChatStore } from '../store';
import { MessageList } from './MessageList';

const seed = createSeedState(0, null, false);
const agent = { ...seed.agents[0]!, id: 'agent-a', name: 'ハル' };
const channel = { ...seed.channels[0]!, id: 'c', memberIds: [HUMAN_ID, agent.id] };
const me = { name: 'ソラ', color: '', avatar: '🌸', frame: '' };
const first = message({ id: 'first', content: '調べました' });
const second = message({ id: 'second', content: 'その続き' });

const articleOf = (item: Message) => document.getElementById(messageElementId(item.id))!;
const titlesOf = (item: Message) =>
  within(articleOf(item))
    .queryAllByRole('listitem')
    .map((chip) => chip.firstElementChild?.getAttribute('title'));

beforeEach(() => {
  applyLanguage('ja');
  applyAgentsSnapshot([agent], []);
  applyProfileSnapshot(me);
  const log = { messages: [first, second], status: 'ready' as const, hasMore: false, loadingOlder: false };
  useChatStore.setState({ logs: { c: { ...log, liveAfterSeq: second.seq } } });
  useDelegationStore.setState({ loaded: { c: true } });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useChatStore.setState({ logs: {} });
  useDelegationStore.setState({ loaded: {}, byId: {} });
  applyAgentsSnapshot([], []);
  applyProfileSnapshot({ ...me, name: '', avatar: '' });
});

it('message-updated で、その発言の足元に札が付き・外れる（行は作り直さない）', () => {
  render(<MessageList channel={channel} />);
  const article = articleOf(first);
  expect(titlesOf(first)).toEqual([]);

  act(() => receiveMessageUpdate({ ...first, reactions: [{ actorId: agent.id, emoji: '👀', note: 'ログ確認済み' }] }));
  expect(articleOf(first)).toBe(article);
  expect(titlesOf(first)).toEqual(['ハル のリアクション 👀：ログ確認済み']);
  expect(titlesOf(second)).toEqual([]);

  act(() => receiveMessageUpdate({ ...first }));
  expect(titlesOf(first)).toEqual([]);
  // 読み込んでいない発言の更新は一覧に足さない
  act(() =>
    receiveMessageUpdate(message({ id: 'elsewhere', reactions: [{ actorId: HUMAN_ID, emoji: '👍', note: null }] })),
  );
  expect(document.getElementById(messageElementId('elsewhere'))).toBeNull();
});

it('バーから付けると、コマンドの戻り値ですぐに自分の札が出る', async () => {
  const react = vi
    .spyOn(chatApi, 'react')
    .mockImplementation((_id, emoji) =>
      Promise.resolve({ ...second, reactions: [{ actorId: HUMAN_ID, emoji: emoji!, note: null }] }),
    );
  render(<MessageList channel={channel} />);
  fireEvent.click(within(articleOf(second)).getByRole('button', { name: '✨ でリアクション' }));
  await waitFor(() => expect(titlesOf(second)).toHaveLength(1));
  expect(react).toHaveBeenCalledWith('second', '✨');
  expect(within(articleOf(second)).getByRole('button', { name: 'リアクション ✨ を外す' })).toBeTruthy();
  expect(screen.getAllByRole('toolbar', { name: 'リアクションを付ける' })).toHaveLength(2);
});
