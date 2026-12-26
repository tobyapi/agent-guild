// @vitest-environment jsdom
// 候補の札は、タグではなく開いているチャンネルでの役割（左の一覧と同じ言葉・色）。役割なしは札なし。
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AgentSections, applyAgentsSnapshot } from '@/features/agents';
import { MOCK_TEMPLATES } from '@/shared/api/mock/seedTemplates';
import type { Agent, Channel, RoleName } from '@/shared/types/domain';
import { buildMentionOptions } from '../model/mentionQuery';
import { MentionSuggestions } from './MentionSuggestions';

vi.mock('@/features/runtime', () => ({
  BackendTag: () => null,
  useAgentActivity: () => undefined,
  useBackend: () => undefined,
}));
vi.mock('@/features/frames', () => ({ MemberAvatar: () => null }));

const labelOf = (id: string) => MOCK_TEMPLATES.find((template) => template.id === id)?.label ?? '';
// タグは作業者のまま
const AGENT = {
  id: 'w',
  name: 'ワーカー',
  tags: [labelOf('worker')],
  role: '',
  deletedAt: null,
  backend: 'claude',
  avatar: '🙂',
  color: '#5865f2',
} as unknown as Agent;

beforeEach(() => applyAgentsSnapshot([AGENT], MOCK_TEMPLATES));
afterEach(() => {
  cleanup();
  applyAgentsSnapshot([], []);
});

function channelWith(role: RoleName | null, memberIds = ['w']): Channel {
  const row = { agentId: 'w', role, unmentioned: 'ignore', consultable: false, canDelegate: false, notify: false };
  return { id: 'c1', name: 'c1', memberIds, roles: [row] } as unknown as Channel;
}

function suggestions(channel: Channel) {
  return (
    <MentionSuggestions
      id="list"
      channel={channel}
      query=""
      options={buildMentionOptions([AGENT], channel.memberIds)}
      activeIndex={0}
      onPick={() => undefined}
      onHover={() => undefined}
    />
  );
}

const badgeIn = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-role-badge]');

it('作業者タグの人をマネージャーに移すと、候補の札もマネージャーになり、左の一覧の札と同じ', () => {
  const { container, rerender } = render(suggestions(channelWith('role-worker')));
  expect(badgeIn(container)?.textContent).toBe(labelOf('worker'));

  rerender(suggestions(channelWith('role-manager')));
  expect(badgeIn(container)?.textContent).toBe(labelOf('manager'));
  expect(container.textContent).not.toContain(labelOf('worker'));

  const sidebar = render(<AgentSections channel={channelWith('role-manager')} />);
  expect(badgeIn(container)?.outerHTML).toBe(badgeIn(sidebar.container)?.outerHTML);
});

it('チャンネル外の候補も、このチャンネルでの役割の札', () => {
  const { container } = render(suggestions(channelWith('role-expert', [])));
  expect(badgeIn(container)?.textContent).toBe(labelOf('expert'));
});

it('役割なしは札を出さない（タグも出さない）', () => {
  const { container } = render(suggestions(channelWith(null)));
  expect(badgeIn(container)).toBeNull();
  expect(container.textContent).not.toContain(labelOf('worker'));
});
