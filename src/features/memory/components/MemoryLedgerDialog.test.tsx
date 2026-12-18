// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { memoryApi } from '../api';
import { ledgerOf } from '../memory.test-support';
import { closeMemoryLedger, openMemoryLedger } from '../store';
import { channels, episode, frozen, hal, openLedger, pinned, prepareDialogs, rowOf } from './ledger.test-support';
import { MemoryLedgerDialog } from './MemoryLedgerDialog';

vi.mock('../api', () => ({
  memoryApi: { ledger: vi.fn(), board: vi.fn(), add: vi.fn(), update: vi.fn(), remove: vi.fn(), forgetTopic: vi.fn() },
}));
vi.mock('@/shared/ui', async (original) => ({
  ...(await original<object>()),
  notifyInfo: vi.fn(),
  reportError: vi.fn(),
}));

const api = vi.mocked(memoryApi);
const fullPatch = { body: null, importance: null, class: null, kind: null, scope: null, archived: null };

beforeEach(() => {
  prepareDialogs();
  api.ledger.mockResolvedValue(ledgerOf([pinned, episode, frozen], { coreLimit: 20, memoryFileChars: 4500 }));
  api.update.mockResolvedValue(episode);
});

afterEach(() => {
  cleanup();
  act(() => closeMemoryLedger());
  vi.clearAllMocks();
});

it('shows the gauges and the three sections, with the archive folded', async () => {
  const dialog = await openLedger();
  expect(dialog.getByRole('meter', { name: '刻印' }).getAttribute('aria-valuetext')).toBe(`${pinned.chars} / 20 文字`);
  expect(dialog.getByRole('meter', { name: '専用メモ（MEMORY.md）' }).getAttribute('aria-valuenow')).toBe('4000');
  expect(dialog.getByRole('heading', { name: /^刻印/ }).textContent).toBe('刻印1');
  expect(dialog.getByRole('heading', { name: /^エピソード/ }).textContent).toBe('エピソード1');
  expect(screen.getByText(frozen.body).closest('details')?.open).toBe(false);
  expect(rowOf(episode.body).getByRole('combobox', { name: '範囲' })).toHaveProperty('value', 'lobby');
  expect(rowOf(episode.body).getByText('想起 2 回')).toBeTruthy();
  expect(rowOf(pinned.body).queryByText('まだ思い出していません')).toBeNull();
});

it('pins and unpins, and offers the archive only to episodes', async () => {
  await openLedger();
  fireEvent.click(rowOf(episode.body).getByRole('button', { name: '刻印にする' }));
  await waitFor(() => expect(api.update).toHaveBeenCalledWith(episode.id, { ...fullPatch, kind: 'core' }));
  await waitFor(() => expect(api.ledger).toHaveBeenCalledTimes(2));

  const unpin = rowOf(pinned.body).getByRole('button', { name: '刻印から外す' });
  await waitFor(() => expect(unpin).toHaveProperty('disabled', false));
  fireEvent.click(unpin);
  await waitFor(() => expect(api.update).toHaveBeenLastCalledWith(pinned.id, { ...fullPatch, kind: 'episode' }));
  expect(rowOf(pinned.body).queryByRole('button', { name: '氷室へ送る' })).toBeNull();
});

it('sends an episode to the archive and brings an archived one back', async () => {
  await openLedger();
  fireEvent.click(rowOf(episode.body).getByRole('button', { name: '氷室へ送る' }));
  await waitFor(() => expect(api.update).toHaveBeenCalledWith(episode.id, { ...fullPatch, archived: true }));
  const restore = rowOf(frozen.body).getByRole('button', { name: '氷室から戻す' });
  await waitFor(() => expect(restore).toHaveProperty('disabled', false));
  fireEvent.click(restore);
  await waitFor(() => expect(api.update).toHaveBeenLastCalledWith(frozen.id, { ...fullPatch, archived: false }));
});

it('moves a memory to another scope, and shows a refusal next to the row', async () => {
  api.update.mockRejectedValueOnce({ code: 'validation', message: '刻印の容量を超えます', field: null });
  await openLedger();
  fireEvent.change(rowOf(pinned.body).getByRole('combobox', { name: '範囲' }), { target: { value: 'lobby' } });
  await waitFor(() =>
    expect(api.update).toHaveBeenCalledWith(pinned.id, {
      ...fullPatch,
      scope: { type: 'channel', channelId: 'lobby' },
    }),
  );
  expect((await rowOf(pinned.body).findByRole('alert')).textContent).toBe('刻印の容量を超えます');
});

it('shows the loading state, then a retry when the ledger cannot be read', async () => {
  api.ledger.mockRejectedValueOnce({ code: 'storage', message: '読めません' });
  render(<MemoryLedgerDialog channels={channels} />);
  act(() => openMemoryLedger(hal));
  expect(screen.getByRole('status').textContent).toBe('記憶を読み込んでいます…');
  expect((await screen.findByRole('alert')).textContent).toBe('記憶を読み込めませんでした。');
  fireEvent.click(screen.getByRole('button', { name: '読み込み直す' }));
  expect(await screen.findByText(pinned.body)).toBeTruthy();
  expect(api.ledger).toHaveBeenCalledTimes(2);
});

it('shows an empty notebook with a way to add the first memory', async () => {
  api.ledger.mockResolvedValue(ledgerOf([]));
  const dialog = await openLedger('');
  expect(await dialog.findByText('まだ記憶がありません')).toBeTruthy();
  expect(dialog.queryByRole('heading', { name: /この話題/ })).toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: '記憶を足す' }));
  expect(dialog.getByRole('form', { name: '記憶を足す' })).toBeTruthy();
});

it('closes from the close button', async () => {
  const dialog = await openLedger();
  fireEvent.click(dialog.getByRole('button', { name: '閉じる' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});
