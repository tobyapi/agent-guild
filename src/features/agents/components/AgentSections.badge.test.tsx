// @vitest-environment jsdom
// 行の札はタグではなく、そのチャンネルでの役割（見出しと同じ言葉）。ドラッグで役割が変わると札も変わる。役割なしは札なし。
import { useState } from 'react';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Agent, Channel, ChannelRole, RoleName } from '@/shared/types/domain';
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
// w は作業者タグのまま、チャンネルの役割だけ変わる
const AGENTS = [agent('w', ['作業者'])];

vi.mock('../hooks/useAgents', () => ({
  useActiveAgents: () => AGENTS,
  useTemplates: () => TEMPLATES,
}));
vi.mock('@/features/runtime', () => ({
  BackendTag: ({ compact }: { compact?: boolean }) => <i data-compact={compact} />,
  useAgentActivity: () => undefined,
  useBackend: () => undefined,
}));
vi.mock('@/features/frames', () => ({ MemberAvatar: () => null }));

afterEach(cleanup);

const labelOf = (id: string) => TEMPLATES.find((template) => template.id === id)?.label;
const row = (agentId: string, role: RoleName | null): ChannelRole => ({
  agentId,
  role,
  unmentioned: 'ignore',
  consultable: false,
  canDelegate: false,
  notify: false,
});

/** 落とすとチャンネルの行を書き換える（ストアの代わり） */
function Harness({ initial = row('w', 'role-worker') }: { initial?: ChannelRole }) {
  const [roles, setRoles] = useState<ChannelRole[]>([initial]);
  const channel = { id: 'c1', name: 'c1', roles } as unknown as Channel;
  return (
    <AgentSections
      channel={channel}
      onChangeRole={(agentId, role) => Promise.resolve(setRoles([row(agentId, role)]))}
    />
  );
}

function dragTo(container: HTMLElement, agentId: string, zone: string) {
  const data = new Map<string, string>();
  const dataTransfer = {
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
    setDragImage: () => undefined,
    get types() {
      return [...data.keys()];
    },
  };
  const item = container.querySelector(`[data-agent-row="${agentId}"]`)?.closest('li');
  fireEvent.dragStart(item as HTMLElement, { dataTransfer });
  fireEvent.drop(container.querySelector(`[data-role="${zone}"]`) as HTMLElement, { dataTransfer });
}

const badge = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[data-agent-row="w"] [data-role-badge]');

it('札はタグではなくチャンネルでの役割で、ドラッグで移すと札も変わる', async () => {
  const { container, findByText } = render(<Harness />);
  expect(badge(container)?.dataset.roleBadge).toBe('role-worker');
  expect(badge(container)?.textContent).toBe(labelOf('worker'));

  dragTo(container, 'w', 'role-manager');
  await findByText(labelOf('manager') ?? '', { selector: '[data-agent-row="w"] [data-role-badge] *' });
  expect(badge(container)?.dataset.roleBadge).toBe('role-manager');
  // タグ（作業者）は行に出ない
  expect(container.querySelector('[data-agent-row="w"]')?.textContent).not.toContain(labelOf('worker'));
});

it('役割なしへ移すと札を出さない（見出しの「役割なし」と食い違わない）', async () => {
  const { container } = render(<Harness />);
  dragTo(container, 'w', 'none');
  await vi.waitFor(() => expect(badge(container)).toBeNull());
  expect(container.querySelector('[data-role="none"] [data-agent-row="w"]')).not.toBeNull();
});

it('スイッチの保存値が残る役割なしの行でも、ほかの役割なしと同じ見た目で、役割へ移すと札が出る', async () => {
  const text = (container: HTMLElement) => container.querySelector('[data-agent-row="w"]')?.textContent;
  const plain = render(<Harness initial={row('w', null)} />);
  const expected = text(plain.container);
  plain.unmount();
  const { container } = render(<Harness initial={{ ...row('w', null), unmentioned: 'answer', consultable: true }} />);
  expect(badge(container)).toBeNull();
  expect(text(container)).toBe(expected);
  expect(text(container)).not.toContain(labelOf('worker')); // タグは出ない

  dragTo(container, 'w', 'role-expert');
  await vi.waitFor(() => expect(badge(container)?.dataset.roleBadge).toBe('role-expert'));
});

it('AI の札は、状態を印だけで出す狭い形にする（名前の場所を残す）', () => {
  const { container } = render(<Harness />);
  expect(container.querySelector('[data-agent-row="w"] [data-compact="true"]')).not.toBeNull();
});
