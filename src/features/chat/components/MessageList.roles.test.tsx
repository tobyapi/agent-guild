// @vitest-environment jsdom
// 発言の見出しの札と本文のメンションの色は、タグではなくそのチャンネルでの今の役割。過去の発言も役割を移すとすぐ変わる。
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AgentSections, applyAgentsSnapshot } from '@/features/agents';
import { applyProfileSnapshot } from '@/features/profile';
import { createSeedState } from '@/shared/api/mock/seed';
import { MOCK_TEMPLATES } from '@/shared/api/mock/seedTemplates';
import { HUMAN_ID } from '@/shared/types/domain';
import type { Agent, Channel, Message, RoleName } from '@/shared/types/domain';
import { messageElementId } from '../jump';
import { message } from '../model/choiceFixtures.test-support';
import { MessageList } from './MessageList';

const log = vi.hoisted(() => ({ messages: [] as Message[] }));
vi.mock('@/features/frames', () => ({ MemberAvatar: () => null }));
vi.mock('@/features/runtime', () => ({
  BackendTag: () => null,
  useAgentActivity: () => undefined,
  useBackend: () => undefined,
}));
vi.mock('./MessageAvatar', () => ({ MessageAvatar: () => null }));
vi.mock('./MessageReactions', () => ({ MessageReactions: () => null }));
vi.mock('../hooks/useChannelLog', () => ({
  useChannelLog: () => ({
    messages: log.messages,
    hasMore: false,
    ready: true,
    loadingOlder: false,
    liveAfterSeq: Number.MAX_SAFE_INTEGER,
    requestOlder: () => {},
  }),
}));
vi.mock('../hooks/useChannelDelegations', () => ({
  useChannelDelegations: () => ({ byId: {}, links: new Map() }),
}));
vi.mock('../hooks/useMessageScroll', () => ({
  useMessageScroll: () => ({ onScroll: () => {}, requestOlder: () => {}, showJump: false, jumpToBottom: () => {} }),
}));

const template = (id: string) => MOCK_TEMPLATES.find((candidate) => candidate.id === id)!;
// タグは作業者のまま
const worker: Agent = {
  ...createSeedState(0, null, false).agents[0]!,
  id: 'w',
  name: 'ワーカー',
  tags: [template('worker').label],
  deletedAt: null,
};
const gone: Agent = { ...worker, id: 'gone', name: '退出者', deletedAt: 1 };

function channelWith(role: RoleName | null): Channel {
  const row = { role, unmentioned: 'ignore', consultable: false, canDelegate: false, notify: false } as const;
  return {
    id: 'c',
    name: 'c',
    topic: '',
    memberIds: [HUMAN_ID, 'w'],
    roles: [
      { ...row, agentId: 'w' },
      { ...row, agentId: 'gone' },
    ],
  } as unknown as Channel;
}

beforeEach(() => {
  applyAgentsSnapshot([worker, gone], MOCK_TEMPLATES);
  applyProfileSnapshot({ name: 'アキ', avatar: '', frame: '', color: '' });
  log.messages = [
    message({ id: 'past', seq: 1, authorId: 'w', content: '前の発言' }),
    message({ id: 'call', seq: 2, authorId: HUMAN_ID, content: '@ワーカー と @アキ' }),
    message({ id: 'left', seq: 3, authorId: 'gone', content: '退出前の発言' }),
    message({ id: 'lost', seq: 4, authorId: 'unknown', content: '不明' }),
  ];
});
afterEach(() => {
  cleanup();
  applyAgentsSnapshot([], []);
  applyProfileSnapshot({ name: '', avatar: '', frame: '', color: '' });
});

const badge = (id: string) =>
  document.getElementById(messageElementId(id))?.querySelector<HTMLElement>('[data-role-badge]') ?? null;
const chip = (id: string) => document.querySelector<HTMLElement>(`.mention[data-mention-id="${id}"]`);

it('役割を移すと、過去の発言の札とメンションの色がすぐ変わり、左の一覧の札と同じになる', () => {
  const view = render(<MessageList channel={channelWith('role-worker')} />);
  expect(badge('past')?.textContent).toBe(template('worker').label);
  expect(chip('w')?.outerHTML).toContain(`--kind-${template('worker').accent}`);
  const human = chip(HUMAN_ID)?.outerHTML;

  view.rerender(<MessageList channel={channelWith('role-manager')} />);
  expect(badge('past')?.textContent).toBe(template('manager').label);
  expect(chip('w')?.outerHTML).toContain(`--kind-${template('manager').accent}`);
  expect(chip('w')?.outerHTML).not.toContain(`--kind-${template('worker').accent}`);
  expect(chip(HUMAN_ID)?.outerHTML).toBe(human);

  const inLog = badge('past')?.outerHTML;
  const sidebar = render(<AgentSections channel={channelWith('role-manager')} />);
  expect(sidebar.container.querySelector('[data-role-badge]')?.outerHTML).toBe(inLog);
});

it('役割なしは札を出さず、メンションは中立の色', () => {
  render(<MessageList channel={channelWith(null)} />);
  expect(badge('past')).toBeNull();
  expect(document.getElementById(messageElementId('past'))?.textContent).not.toContain(template('worker').label);
  expect(chip('w')).not.toBeNull();
  expect(chip('w')?.outerHTML).not.toContain('--kind-');
});

it('人間・削除済み・不明の発言には、行があっても札を出さない', () => {
  render(<MessageList channel={channelWith('role-manager')} />);
  for (const id of ['call', 'left', 'lost']) expect(badge(id)).toBeNull();
  act(() => applyAgentsSnapshot([{ ...worker, deletedAt: 1 }, gone], MOCK_TEMPLATES));
  expect(badge('past')).toBeNull();
});
