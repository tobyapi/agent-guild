// @vitest-environment jsdom
// 画面の振る舞い: 左の「チャンネル」「メンバー」は見出しで別々に開閉でき、状態は端末に残る。閉じても中の動きは見出しの灯で分かる。
import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { setActivity } from '@/features/runtime';
import { SEED_IDS } from '@/shared/api/mock/seedIds';
import { advance, bootApp, closeApp, openDialog } from './appFlow.test-support';
import { SIDEBAR_GROUPS_STORAGE_KEY } from './sidebarGroups';

const SLOW = { timeout: 30_000 };

beforeAll(bootApp, 30_000);
afterAll(() => {
  closeApp();
  localStorage.removeItem(SIDEBAR_GROUPS_STORAGE_KEY);
});

const sidebar = () => within(screen.getByRole('complementary', { name: 'サイドバー' }));
const toggle = (name: string) => sidebar().getByRole('button', { name: new RegExp(`^${name}(（|$)`) });
const panel = (name: string) => document.getElementById(toggle(name).getAttribute('aria-controls') ?? '')!;
const lamp = (name: string) => toggle(name).querySelector('span[aria-hidden="true"]');
const stored = () => JSON.parse(localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY) ?? 'null') as unknown;

function idle() {
  act(() => setActivity({ activities: [], queues: [] }));
}

it('初めは両方とも開いていて、役割の区画と「エージェントを追加」は「メンバー」の中にある', SLOW, () => {
  for (const name of ['チャンネル', 'メンバー']) {
    expect(toggle(name).getAttribute('aria-expanded')).toBe('true');
    expect(toggle(name).tagName).toBe('BUTTON');
    expect(toggle(name).closest('h2')).not.toBeNull();
    expect(panel(name).hidden).toBe(false);
  }
  expect(panel('メンバー').querySelectorAll('[data-role]').length).toBeGreaterThan(3);
  expect(panel('メンバー').textContent).toContain('エージェントを追加');
  // 役割ごとの区画には開閉のボタンがない
  expect(panel('メンバー').querySelector('[aria-expanded]')).toBeNull();
});

it('片方だけ閉じられ、中の行は画面と読み上げから外れ、状態を端末に残す', SLOW, () => {
  fireEvent.click(toggle('チャンネル'));
  expect(toggle('チャンネル').getAttribute('aria-expanded')).toBe('false');
  expect(panel('チャンネル').hidden).toBe(true);
  expect(panel('メンバー').hidden).toBe(false);
  expect(stored()).toEqual({ channels: false, members: true });
  fireEvent.click(toggle('メンバー'));
  expect(sidebar().queryByRole('button', { name: /エージェントを追加/ })).toBeNull();
  expect(stored()).toEqual({ channels: false, members: false });
  fireEvent.click(toggle('チャンネル'));
  expect(stored()).toEqual({ channels: true, members: false });
  fireEvent.click(toggle('メンバー'));
  expect(sidebar().getByRole('button', { name: /エージェントを追加/ })).toBeTruthy();
});

it('閉じていても「＋」でチャンネルを作れる', SLOW, async () => {
  fireEvent.click(toggle('チャンネル'));
  fireEvent.click(sidebar().getByRole('button', { name: 'チャンネルを作成' }));
  await advance(100);
  expect(within(openDialog()).getByText('チャンネルを作成')).toBeTruthy();
  fireEvent.click(within(openDialog()).getByRole('button', { name: 'キャンセル' }));
  fireEvent.click(toggle('チャンネル'));
});

it('閉じている間だけ、中で動いているものを見出しの灯と言葉で知らせる', SLOW, () => {
  idle();
  const [channelId, agentId] = [SEED_IDS.lobby, SEED_IDS.hal];
  const activity = { channelId, agentId, kind: 'thinking', detail: '考え中', startedAt: 0 } as never;
  act(() => setActivity({ activities: [activity], queues: [{ channelId, running: 1, pending: 0 }] }));
  for (const name of ['チャンネル', 'メンバー']) {
    expect(lamp(name), '開いている間は中の行の灯で分かる').toBeNull();
    fireEvent.click(toggle(name));
    expect(lamp(name)).not.toBeNull();
    expect(toggle(name).textContent).toBe(`${name}（中で実行中）`);
  }
  // 待機だけならチャンネルの灯は輪郭（言葉も待機）、動いている人がいなければメンバーの灯は消える
  act(() => setActivity({ activities: [], queues: [{ channelId, running: 0, pending: 1 }] }));
  expect(toggle('チャンネル').textContent).toBe('チャンネル（中で待機中）');
  expect(toggle('メンバー').textContent).toBe('メンバー');
  expect(lamp('メンバー')).toBeNull();
  idle();
  expect(lamp('チャンネル')).toBeNull();
});

it('開き直しても、閉じたまとまりは閉じたまま', SLOW, async () => {
  expect(stored()).toEqual({ channels: false, members: false });
  fireEvent.click(toggle('チャンネル'));
  vi.resetModules();
  const { useSidebarGroups } = await import('./sidebarGroupsStore');
  const { renderHook } = await import('@testing-library/react');
  expect(renderHook(() => useSidebarGroups()).result.current).toEqual({ channels: true, members: false });
});
