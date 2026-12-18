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

it('places the blackboard in the channel header without duplicate keys', () => {
  expect(screen.getByRole('button', { name: '黒板' }).getAttribute('aria-haspopup')).toBe('dialog');
  const duplicates = consoleError.mock.calls.filter((args) => args.some((arg) => String(arg).includes('same key')));
  expect(duplicates).toEqual([]);
});

it('opens an agent’s memory notebook from the member panel and adds a memory', async () => {
  const panel = screen.getByRole('complementary', { name: 'チャンネルのメンバー' });
  const open = within(panel).getAllByRole('button', { name: /の記憶の手帳を開く$/ })[0]!;
  const name = open.getAttribute('aria-label')!.replace(' の記憶の手帳を開く', '');
  fireEvent.click(open);
  await advance(200);
  const dialog = within(openDialog());
  expect(dialog.getByRole('heading', { name: `${name} の記憶の手帳` })).toBeTruthy();
  expect(dialog.getByRole('meter', { name: '刻印' })).toBeTruthy();

  fireEvent.click(dialog.getByRole('button', { name: '記憶を足す' }));
  const form = within(dialog.getByRole('form', { name: '記憶を足す' }));
  fireEvent.change(form.getByRole('textbox', { name: '内容' }), { target: { value: '画面のテストで足した記憶' } });
  fireEvent.click(form.getByRole('button', { name: '足す' }));
  await advance(400);
  expect(dialog.getByText('画面のテストで足した記憶')).toBeTruthy();
  await closeDialog();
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
