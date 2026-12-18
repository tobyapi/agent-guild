// @vitest-environment jsdom
// 「リアクション」ボタンから開く候補の一覧（ReactionPicker）と、バー（toolbar）のキーボード操作。
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import { REACTION_CHOICES } from '@/shared/lib/reactions';
import { HUMAN_ID } from '@/shared/types/domain';
import { PICKER_COLUMNS, QUICK_REACTIONS } from '../model/reactions';
import { useChatStore } from '../store';
import { answerLikeBackend, seedMessage, StoredReactions } from './MessageReactions.test-support';

const trigger = () => screen.getByRole('button', { name: 'リアクション' });
const options = () => within(screen.getByRole('menu', { name: 'リアクションを選ぶ' })).getAllByRole('menuitemcheckbox');
const focused = () => document.activeElement;

beforeEach(() => applyLanguage('ja'));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useChatStore.setState({ logs: {} });
});

it('すべての候補を開き、選ぶと閉じてボタンへ戻る。付けているものはチェック済みで開き、選ぶと外れる', async () => {
  seedMessage(undefined);
  const react = answerLikeBackend();
  render(<StoredReactions />);
  fireEvent.click(trigger());
  expect(trigger().getAttribute('aria-expanded')).toBe('true');
  expect(options().map((option) => option.textContent)).toEqual(REACTION_CHOICES);
  expect(focused()).toBe(options()[0]);

  fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '🎉 でリアクション' }));
  expect(screen.queryByRole('menu')).toBeNull();
  expect(focused()).toBe(trigger());
  await waitFor(() => expect(screen.getByRole('button', { name: 'リアクション 🎉 を外す' })).toBeTruthy());
  expect(react).toHaveBeenLastCalledWith('m1', '🎉');

  fireEvent.click(trigger());
  const checked = screen.getByRole('menuitemcheckbox', { checked: true });
  expect(checked.textContent).toBe('🎉');
  expect(focused()).toBe(checked);
  fireEvent.click(checked);
  await waitFor(() => expect(screen.queryByRole('list')).toBeNull());
  expect(react).toHaveBeenLastCalledWith('m1', null);
});

it('Tab で届くのは「リアクション」だけで、←→ でよく使う絵文字へ動ける（端で折り返す）', () => {
  seedMessage([{ actorId: HUMAN_ID, emoji: QUICK_REACTIONS[1]!, note: null }]);
  render(<StoredReactions />);
  const bar = within(screen.getByRole('toolbar', { name: 'リアクションを付ける' })).getAllByRole('button');
  expect(bar.map((button) => button.tabIndex)).toEqual([...QUICK_REACTIONS.map(() => -1), 0]);
  expect(bar.map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false', null]);

  trigger().focus();
  fireEvent.keyDown(trigger(), { key: 'ArrowLeft' });
  expect(focused()).toBe(bar[QUICK_REACTIONS.length - 1]);
  fireEvent.keyDown(focused()!, { key: 'ArrowRight' });
  expect(focused()).toBe(trigger());
  fireEvent.keyDown(trigger(), { key: 'ArrowRight' });
  expect(focused()).toBe(bar[0]);
  fireEvent.keyDown(focused()!, { key: 'End' });
  expect(focused()).toBe(trigger());
});

it('キーボードだけで開き、升目を動いて選ぶ。Esc は選ばずに閉じてボタンへ戻る', async () => {
  seedMessage(undefined);
  const react = answerLikeBackend();
  render(<StoredReactions />);
  trigger().focus();
  fireEvent.keyDown(trigger(), { key: 'ArrowDown' });
  expect(focused()).toBe(options()[0]);
  fireEvent.keyDown(focused()!, { key: 'ArrowRight' });
  expect(focused()).toBe(options()[1]);
  fireEvent.keyDown(focused()!, { key: 'ArrowDown' });
  expect(focused()).toBe(options()[1 + PICKER_COLUMNS]);
  fireEvent.keyDown(focused()!, { key: 'End' });
  expect(focused()).toBe(options().at(-1));
  fireEvent.keyDown(focused()!, { key: 'ArrowRight' });
  expect(focused()).toBe(options().at(-1));
  fireEvent.keyDown(focused()!, { key: 'Home' });
  expect(focused()).toBe(options()[0]);

  fireEvent.keyDown(focused()!, { key: 'Escape' });
  expect(screen.queryByRole('menu')).toBeNull();
  expect(focused()).toBe(trigger());
  expect(react).not.toHaveBeenCalled();

  // Enter・Space はボタンの click になる
  fireEvent.keyDown(trigger(), { key: 'ArrowUp' });
  fireEvent.keyDown(focused()!, { key: 'ArrowRight' });
  fireEvent.click(focused()!);
  await waitFor(() => expect(react).toHaveBeenCalledWith('m1', REACTION_CHOICES[1]));
  expect(focused()).toBe(trigger());
});

it('外を押す・Tab では、選ばずに閉じる（一覧の中を押しても閉じない）', () => {
  seedMessage(undefined);
  const react = answerLikeBackend();
  render(
    <>
      <StoredReactions />
      <p>ほかの発言</p>
    </>,
  );
  fireEvent.click(trigger());
  fireEvent.mouseDown(options()[2]!);
  expect(screen.getByRole('menu')).toBeTruthy();
  fireEvent.mouseDown(screen.getByText('ほかの発言'));
  expect(screen.queryByRole('menu')).toBeNull();
  expect(trigger().getAttribute('aria-expanded')).toBe('false');

  fireEvent.click(trigger());
  fireEvent.keyDown(options()[0]!, { key: 'Tab' });
  expect(screen.queryByRole('menu')).toBeNull();
  expect(react).not.toHaveBeenCalled();
});
