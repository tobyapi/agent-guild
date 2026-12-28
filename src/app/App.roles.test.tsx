// @vitest-environment jsdom
// 画面の振る舞い（案C 段3）: 左のサイドバーは今のチャンネルでの役割ごとに分かれ、ドラッグか Alt+↑/↓ で役割が変わる。
import { act, fireEvent } from '@testing-library/react';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { SEED_IDS } from '@/shared/api/mock/seedIds';
import { advance, bootApp, closeApp } from './appFlow.test-support';

const SLOW = { timeout: 30_000 };

beforeAll(bootApp, 30_000);
afterAll(closeApp);

const zone = (role: string) => {
  const found = document.querySelector<HTMLElement>(`[data-role="${role}"]`);
  if (!found) throw new Error(`区分 ${role} がありません`);
  return found;
};
const row = (id: string) => {
  const found = document.querySelector<HTMLElement>(`[data-agent-row="${id}"]`);
  if (!found) throw new Error(`行 ${id} がありません`);
  return found;
};
const zoneOf = (id: string) => row(id).closest<HTMLElement>('[data-role]')?.dataset.role;

/** jsdom にない DataTransfer の代わり（型ごとの文字だけを運ぶ） */
function fakeDataTransfer() {
  const data = new Map<string, string>();
  return {
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? '',
    get types() {
      return [...data.keys()];
    },
    dropEffect: 'none',
    effectAllowed: 'all',
  };
}

it('区分は役割ごとの4つで、行の札はそのチャンネルでの役割', SLOW, () => {
  for (const role of ['role-manager', 'role-worker', 'role-expert', 'none']) expect(zone(role)).toBeTruthy();
  expect(document.querySelectorAll('[data-role]')).toHaveLength(4);
  expect(zoneOf(SEED_IDS.hal)).toBe('role-worker');
  expect(row(SEED_IDS.hal).textContent).toContain('作業者');
  expect(zone('none').textContent).toContain('ここへドラッグで役割を変える');
});

it('別の区分へドラッグすると、今のチャンネルでの役割が変わる', SLOW, async () => {
  const dataTransfer = fakeDataTransfer();
  const item = row(SEED_IDS.hal).closest('li');
  expect(item?.getAttribute('draggable')).toBe('true');
  fireEvent.dragStart(item as HTMLElement, { dataTransfer });
  fireEvent.dragOver(zone('none'), { dataTransfer });
  fireEvent.drop(zone('none'), { dataTransfer });
  await advance(500);
  expect(zoneOf(SEED_IDS.hal)).toBe('none');
  expect(row(SEED_IDS.hal).textContent).not.toContain('作業者'); // 札は役割に付いて動く（役割なしは札なし）
});

it('ファイルなどほかのドラッグは受けない', SLOW, async () => {
  const dataTransfer = fakeDataTransfer();
  dataTransfer.setData('text/plain', SEED_IDS.hal);
  fireEvent.drop(zone('role-manager'), { dataTransfer });
  await advance(500);
  expect(zoneOf(SEED_IDS.hal)).toBe('none');
});

it('行で Alt+↑ を押すと上の区分へ移り、フォーカスは同じ人の行に残る', SLOW, async () => {
  act(() => row(SEED_IDS.hal).focus());
  fireEvent.keyDown(row(SEED_IDS.hal), { key: 'ArrowUp', altKey: true });
  await advance(500);
  expect(zoneOf(SEED_IDS.hal)).toBe('role-expert');
  expect(document.activeElement).toBe(row(SEED_IDS.hal));
  fireEvent.keyDown(row(SEED_IDS.hal), { key: 'ArrowUp' });
  await advance(500);
  expect(zoneOf(SEED_IDS.hal)).toBe('role-expert'); // Alt なしでは動かない
});
