// @vitest-environment jsdom
import { Profiler } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyAgentsSnapshot } from '@/features/agents';
import { applyProfileSnapshot } from '@/features/profile';
import { createSeedState } from '@/shared/api/mock/seed';
import { applyLanguage } from '@/shared/i18n';
import * as mentions from '@/shared/lib/mentions';
import type { Delegation } from '@/shared/types/domain';
import { receiveDelegation, useDelegationStore } from '../delegationStore';
import { message } from '../model/choiceFixtures.test-support';
import { receiveMessage, useChatStore } from '../store';
import { MessageList } from './MessageList';

const seed = createSeedState(0, null, false);
const agent = { ...seed.agents[0]!, id: 'agent-a', name: 'ハル' };
const channel = { ...seed.channels[0]!, id: 'c', memberIds: ['me', agent.id] };
const me = { name: 'ソラ', color: '', avatar: '🌸', frame: '' };
const first = message({ id: 'first', content: '＠ソラ と @ハル' });
const second = message({ id: 'second', content: 'その続き' });

beforeEach(() => {
  applyLanguage('ja');
  applyAgentsSnapshot([agent], []);
  applyProfileSnapshot(me);
  const log = {
    messages: [first, second],
    status: 'ready' as const,
    hasMore: false,
    loadingOlder: false,
    liveAfterSeq: 2,
  };
  useChatStore.setState({ logs: { c: log } });
  useDelegationStore.setState({ loaded: { c: true } });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useChatStore.setState({ logs: {} });
  useDelegationStore.setState({ loaded: {}, byId: {} });
  applyAgentsSnapshot([], []);
  applyProfileSnapshot({ ...me, name: '', avatar: '' });
  applyLanguage('ja');
});

it('新着だけを解析し、同内容の再取得では自分宛てとそれ以外の判定をどちらも再利用する', () => {
  const parse = vi.spyOn(mentions, 'parseMentions');
  const view = render(<MessageList channel={channel} />);
  expect(parse).toHaveBeenCalledTimes(2);
  act(() => receiveMessage(message({ content: '@ソラ' })));
  expect(parse).toHaveBeenCalledTimes(3);
  act(() => {
    applyAgentsSnapshot([{ ...agent }], []);
    applyProfileSnapshot({ ...me });
  });
  view.rerender(<MessageList channel={{ ...channel, memberIds: [...channel.memberIds] }} />);
  expect(parse).toHaveBeenCalledTimes(3);
  view.rerender(<MessageList channel={{ ...channel, memberIds: ['me'] }} />);
  expect(parse).toHaveBeenCalledTimes(6);
});

it('改名・削除・言語切り替えで行の強調とメンションの表示を更新する', () => {
  render(<MessageList channel={channel} />);
  const row = document.getElementById('message-first')!;
  const chip = () => row.querySelector('[data-mention-id="agent-a"]');
  expect(row.hasAttribute('data-self')).toBe(true);
  expect(chip()?.getAttribute('data-kind')).toBe('agent');
  act(() => applyProfileSnapshot({ ...me, name: 'アキ' }));
  expect(row.hasAttribute('data-self')).toBe(false);
  expect(row.querySelector('[data-mention-id="me"]')).toBeNull();
  act(() => applyAgentsSnapshot([{ ...agent, name: 'ナツ' }], []));
  expect(chip()).toBeNull();
  act(() => applyAgentsSnapshot([agent], []));
  act(() => applyAgentsSnapshot([{ ...agent, deletedAt: 1 }], []));
  expect(row.hasAttribute('data-deleted')).toBe(true);
  expect(chip()?.getAttribute('title')).toBe('削除済みのエージェント');
  act(() => applyLanguage('en'));
  expect(chip()?.getAttribute('title')).toBe('Deleted agent');
});

it('別室の割り振りでは一覧を再描画せず、同室のまとめには見出しと戻るリンクを付ける', () => {
  const rendered = vi.fn();
  render(
    <Profiler id="list" onRender={rendered}>
      <MessageList channel={channel} />
    </Profiler>,
  );
  const row = document.getElementById('message-second')!;
  expect(row.hasAttribute('data-head')).toBe(false);
  const plan: Delegation = {
    id: 'd',
    channelId: 'other',
    managerId: agent.id,
    messageId: 'plan',
    status: 'running',
    subtasks: [],
    summaryMessageId: null,
    createdAt: 0,
    updatedAt: 1,
  };
  rendered.mockClear();
  act(() => receiveDelegation(plan));
  act(() => receiveDelegation({ ...plan, updatedAt: 2, summaryMessageId: 'elsewhere' }));
  expect(rendered).not.toHaveBeenCalled();
  act(() => receiveDelegation({ ...plan, id: 'here', channelId: 'c', summaryMessageId: second.id }));
  expect(rendered).toHaveBeenCalled();
  const summary = document.getElementById('message-second')!;
  expect(summary.hasAttribute('data-head')).toBe(true);
  expect(summary.querySelector('header button')).not.toBeNull();
  rendered.mockClear();
  act(() => receiveDelegation({ ...plan, updatedAt: 3, status: 'done' }));
  expect(rendered).not.toHaveBeenCalled();
});
