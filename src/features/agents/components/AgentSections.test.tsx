// @vitest-environment jsdom
// S-2: 役割なしで前のスイッチのままの人は印が付き、同じ「役割なし」へ落としても全部オフの行を書く。
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Agent, Channel, ChannelRole } from '@/shared/types/domain';
import { TEMPLATES } from '../model/fixtures.test-support';
import { AgentSections } from './AgentSections';

const agent = (id: string, tags: string[]) =>
  ({
    id,
    tags,
    name: id,
    deletedAt: null,
    backend: 'claude',
    avatar: null,
    color: null,
    frame: [],
  }) as unknown as Agent;
const AGENTS = [agent('quiet', ['独自タグ']), agent('carried', ['独自タグ']), agent('w', ['作業者'])];

vi.mock('../hooks/useAgents', () => ({
  useActiveAgents: () => AGENTS,
  useTemplates: () => TEMPLATES,
  useTagAccent: () => null,
}));
vi.mock('@/features/runtime', () => ({
  BackendTag: () => null,
  useAgentActivity: () => undefined,
  useBackend: () => undefined,
}));
vi.mock('@/features/frames', () => ({ MemberAvatar: () => null }));

afterEach(cleanup);

const off = (agentId: string): ChannelRole => ({
  agentId,
  role: null,
  unmentioned: 'ignore',
  consultable: false,
  canDelegate: false,
  notify: false,
});
const channel = {
  id: 'c1',
  name: 'c1',
  roles: [off('quiet'), { ...off('carried'), unmentioned: 'answer', consultable: true }],
} as unknown as Channel;

function dropOn(container: HTMLElement, agentId: string, role: string) {
  const data = new Map<string, string>();
  const dataTransfer = {
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
    get types() {
      return [...data.keys()];
    },
  };
  const item = container.querySelector(`[data-agent-row="${agentId}"]`)?.closest('li');
  const zone = container.querySelector(`[data-role="${role}"]`);
  fireEvent.dragStart(item as HTMLElement, { dataTransfer });
  fireEvent.drop(zone as HTMLElement, { dataTransfer });
}

it('役割なしで前のスイッチのままの人だけに印が付く', () => {
  const { container } = render(<AgentSections channel={channel} onChangeRole={vi.fn()} />);
  const marked = [...container.querySelectorAll('[data-old-switches]')].map(
    (mark) => mark.closest<HTMLElement>('[data-agent-row]')?.dataset.agentRow,
  );
  expect(marked).toEqual(['carried']);
});

it('前のスイッチのままの人は、同じ「役割なし」へ落としても役割なし（全部オフ）を書く。ほかの同じ区分へは書かない', () => {
  const change = vi.fn().mockResolvedValue(undefined);
  const { container } = render(<AgentSections channel={channel} onChangeRole={change} />);
  dropOn(container, 'carried', 'none');
  expect(change).toHaveBeenCalledWith('carried', null);
  change.mockClear();
  dropOn(container, 'quiet', 'none');
  dropOn(container, 'w', 'role-worker');
  expect(change).not.toHaveBeenCalled();
});
