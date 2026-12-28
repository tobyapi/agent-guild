// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { advance, bootApp, closeApp, openDialog } from './appFlow.test-support';

// React は同じ key の兄弟を console.error で知らせる（ヘッダーの操作は兄弟として並ぶ）
const consoleError = vi.spyOn(console, 'error');

beforeAll(bootApp);
afterAll(() => {
  closeApp();
  consoleError.mockRestore();
});

const closeDialog = async () => {
  fireEvent.click(within(openDialog()).getAllByRole('button', { name: '閉じる' })[0]!);
  await advance(0);
};

/** 重なったダイアログの一番上（編集画面の上に開いた記憶の手帳など） */
const topDialog = () => [...document.querySelectorAll<HTMLElement>('dialog[open]')].at(-1)!;

it('places the blackboard in the channel header without duplicate keys', () => {
  expect(screen.getByRole('button', { name: '黒板' }).getAttribute('aria-haspopup')).toBe('dialog');
  const duplicates = consoleError.mock.calls.filter((args) => args.some((arg) => String(arg).includes('same key')));
  expect(duplicates).toEqual([]);
});

it('has no right member panel and no header toggle for it', () => {
  expect(screen.queryByRole('complementary', { name: 'チャンネルのメンバー' })).toBeNull();
  // 左のサイドバーの「メンバー」は開閉の見出し。チャンネル側（ヘッダーを含む）に切り替えのボタンはない
  expect(within(screen.getByRole('main')).queryByRole('button', { name: 'メンバー' })).toBeNull();
});

it('opens an agent’s memory notebook from the agent editor and adds a memory', async () => {
  const row = document.querySelector<HTMLElement>('[data-agent-row]')!;
  fireEvent.click(row);
  await advance(0);
  const name = within(openDialog()).getByRole<HTMLInputElement>('textbox', { name: /名前/ }).value;
  fireEvent.click(within(openDialog()).getByRole('button', { name: '記憶の手帳' }));
  await advance(200);
  const dialog = within(topDialog());
  expect(dialog.getByRole('heading', { name: `${name} の記憶の手帳` })).toBeTruthy();
  expect(dialog.getByRole('meter', { name: '刻印' })).toBeTruthy();

  fireEvent.click(dialog.getByRole('button', { name: '記憶を足す' }));
  const form = within(dialog.getByRole('form', { name: '記憶を足す' }));
  fireEvent.change(form.getByRole('textbox', { name: '内容' }), { target: { value: '画面のテストで足した記憶' } });
  fireEvent.click(form.getByRole('button', { name: '足す' }));
  await advance(400);
  expect(dialog.getByText('画面のテストで足した記憶')).toBeTruthy();
  fireEvent.click(dialog.getAllByRole('button', { name: '閉じる' })[0]!);
  await advance(0);
  await closeDialog(); // 下の編集画面
  expect(document.querySelector('dialog[open]')).toBeNull();
});

it('opens the channel blackboard from the header and writes a line', async () => {
  fireEvent.click(screen.getByRole('button', { name: '黒板' }));
  await advance(200);
  const dialog = within(openDialog());
  expect(dialog.getByRole('meter', { name: '黒板の量' })).toBeTruthy();
  fireEvent.change(dialog.getByRole('textbox', { name: '書き足す' }), { target: { value: '画面のテストで書いた行' } });
  fireEvent.click(dialog.getByRole('button', { name: '書く' }));
  await advance(400);
  const line = dialog.getByText('画面のテストで書いた行').closest('li')!;
  expect(within(line).getByText('あなた')).toBeTruthy();
  await closeDialog();
});
