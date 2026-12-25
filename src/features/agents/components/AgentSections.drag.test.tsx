// @vitest-environment jsdom
// ドラッグ中の見た目（1.0.32 の実画面で行が二重に重なり、次の区画の見出しにかぶった）:
// 写しは画面の外の不透明な複製、元の行は薄く残し、落とせる区画には1行分の空きを作ってほかの行を押し下げる。
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { Agent, Channel } from '@/shared/types/domain';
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
const AGENTS = [agent('m1', ['マネージャー']), agent('m2', ['マネージャー']), agent('w1', ['作業者'])];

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

const channel = { id: 'c1', name: 'c1', roles: [] } as unknown as Channel;

function fakeDataTransfer() {
  const data = new Map<string, string>();
  return {
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
    get types() {
      return [...data.keys()];
    },
    setDragImage: vi.fn<(image: Element, x: number, y: number) => void>(),
    dropEffect: 'none',
    effectAllowed: 'all',
  };
}

function setup() {
  const change = vi.fn().mockResolvedValue(undefined);
  const { container } = render(<AgentSections channel={channel} onChangeRole={change} />);
  const zone = (role: string) => container.querySelector<HTMLElement>(`[data-role="${role}"]`)!;
  const item = (id: string) => container.querySelector(`[data-agent-row="${id}"]`)!.closest('li')!;
  const slots = () => [...container.querySelectorAll('[data-drop-slot]')];
  return { container, change, zone, item, slots };
}

it('つかんだ行の写しは、画面の外に作った複製（一覧の行そのものではない）で、次の描画で片付く', async () => {
  const { item } = setup();
  const dataTransfer = fakeDataTransfer();
  fireEvent.dragStart(item('m2'), { dataTransfer });
  expect(dataTransfer.setDragImage).toHaveBeenCalledTimes(1);
  const ghost = dataTransfer.setDragImage.mock.calls[0]![0] as HTMLElement;
  expect(item('m2').contains(ghost)).toBe(false);
  expect(ghost.parentElement).toBe(document.body);
  expect(ghost.hasAttribute('data-agent-row')).toBe(false); // 行を探す処理に拾われない
  expect(ghost.className).toMatch(/dragImage/);
  await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(ghost.isConnected).toBe(false);
});

it('ドラッグ中は元の行を薄くして残し、落とせる別の区画にだけ1行分の空きを作る', () => {
  const { item, zone, slots } = setup();
  const dataTransfer = fakeDataTransfer();
  fireEvent.dragStart(item('m2'), { dataTransfer });
  expect(item('m2').hasAttribute('data-dragging')).toBe(true);
  expect(item('m1').hasAttribute('data-dragging')).toBe(false);

  // 自分の区画の上: 枠は出るが空きは作らない（同じ区分へは落とさない）
  fireEvent.dragEnter(zone('role-manager'), { dataTransfer });
  expect(zone('role-manager').hasAttribute('data-drop-over')).toBe(true);
  expect(slots()).toHaveLength(0);

  // 別の区画の上: その区画のリストの末尾に空きが1つ。前の区画の枠は消える
  fireEvent.dragEnter(zone('role-worker'), { dataTransfer });
  expect(zone('role-manager').hasAttribute('data-drop-over')).toBe(false);
  expect(slots()).toHaveLength(1);
  expect(zone('role-worker').querySelector('ul > li:last-child')?.hasAttribute('data-drop-slot')).toBe(true);

  // 空の区画: 「ここへドラッグ」の文の代わりに空きの行を出す
  fireEvent.dragEnter(zone('role-ideator'), { dataTransfer });
  expect(zone('role-ideator').querySelector('ul > [data-drop-slot]')).not.toBeNull();
  expect(slots()).toHaveLength(1);

  fireEvent.dragEnd(item('m2'), { dataTransfer });
  expect(item('m2').hasAttribute('data-dragging')).toBe(false);
  expect(slots()).toHaveLength(0);
});

it('区画の中の子へ移っただけでは空きを消さない（出たり消えたりして行が揺れない）。外へ出たら消す', () => {
  const { item, zone, slots } = setup();
  const dataTransfer = fakeDataTransfer();
  fireEvent.dragStart(item('m1'), { dataTransfer });
  fireEvent.dragEnter(zone('role-worker'), { dataTransfer });
  const inside = zone('role-worker').querySelector('[data-agent-row="w1"]')!;
  act(() => {
    zone('role-worker').dispatchEvent(new MouseEvent('dragleave', { bubbles: true, relatedTarget: inside }));
  });
  expect(slots()).toHaveLength(1);
  act(() => {
    zone('role-worker').dispatchEvent(new MouseEvent('dragleave', { bubbles: true, relatedTarget: document.body }));
  });
  expect(slots()).toHaveLength(0);
  expect(zone('role-worker').hasAttribute('data-drop-over')).toBe(false);
});

it('落とすと空きが消えて、役割の変更は今までどおり呼ばれる', () => {
  const { item, zone, slots, change } = setup();
  const dataTransfer = fakeDataTransfer();
  fireEvent.dragStart(item('m1'), { dataTransfer });
  fireEvent.dragOver(zone('role-worker'), { dataTransfer });
  expect(slots()).toHaveLength(1);
  fireEvent.drop(zone('role-worker'), { dataTransfer });
  expect(slots()).toHaveLength(0);
  expect(change).toHaveBeenCalledWith('m1', 'role-worker');
});
