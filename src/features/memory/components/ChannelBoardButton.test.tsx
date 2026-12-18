// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MemoryCard } from '@/shared/types/domain';
import { notifyInfo } from '@/shared/ui';
import { memoryApi } from '../api';
import { card } from '../memory.test-support';
import { useMemoryStore } from '../store';
import { ChannelBoardButton } from './ChannelBoardButton';
import { prepareDialogs } from './ledger.test-support';

vi.mock('../api', () => ({
  memoryApi: { ledger: vi.fn(), board: vi.fn(), add: vi.fn(), update: vi.fn(), remove: vi.fn(), forgetTopic: vi.fn() },
}));
vi.mock('@/shared/ui', async (original) => ({
  ...(await original<object>()),
  notifyInfo: vi.fn(),
  reportError: vi.fn(),
}));

const api = vi.mocked(memoryApi);
const lobby = { id: 'lobby', name: 'ロビー' };
const agents = [
  { id: 'hal', name: 'ハル', deletedAt: null },
  { id: 'gear', name: 'ギア', deletedAt: 5 },
];
const line = (id: number, body: string, agentId: string | null): MemoryCard =>
  card({ id, body, agentId, channelId: 'lobby', kind: 'board' });
const lines = [
  line(1, '金曜までに集計を出す', null),
  line(2, '数値は出典つき', 'hal'),
  line(3, '古い方針', 'gear'),
  line(4, '持ち主のいない行', 'ghost'),
];

beforeEach(() => {
  prepareDialogs();
  api.board.mockResolvedValue(lines);
  api.add.mockResolvedValue(line(5, '来週はレビュー', null));
  api.update.mockResolvedValue(lines[1]!);
  api.remove.mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function openBoard() {
  render(<ChannelBoardButton channel={lobby} agents={agents} />);
  fireEvent.click(screen.getByRole('button', { name: '黒板' }));
  const dialog = within(await screen.findByRole('dialog', { name: '黒板' }));
  await dialog.findByText(lines[0]!.body);
  return dialog;
}

const rowOf = (body: string) => within(screen.getByText(body).closest('li')!);

it('lists the lines oldest first with who wrote them, and how full the board is', async () => {
  const dialog = await openBoard();
  expect(api.board).toHaveBeenCalledWith('lobby');
  const total = lines.reduce((sum, item) => sum + item.chars, 0);
  expect(dialog.getByRole('meter', { name: '黒板の量' }).getAttribute('aria-valuetext')).toBe(`${total} / 800 文字`);
  const rows = within(dialog.getByRole('list', { name: '黒板の行' })).getAllByRole('listitem');
  const authors = ['あなた', 'ハル', 'ギア（削除済み）', 'いなくなったエージェント'];
  authors.forEach((author, index) => expect(within(rows[index]!).getByText(author)).toBeTruthy());
});

it('writes a line and stays ready for the next one', async () => {
  const dialog = await openBoard();
  const input = dialog.getByRole('textbox', { name: '書き足す' });
  fireEvent.change(input, { target: { value: ' 来週はレビュー ' } });
  fireEvent.click(dialog.getByRole('button', { name: '書く' }));
  const written = { agentId: null, channelId: 'lobby', kind: 'board', class: 'note', importance: 3 };
  await waitFor(() => expect(api.add).toHaveBeenCalledWith({ ...written, body: '来週はレビュー' }));
  await waitFor(() => expect(input).toHaveProperty('value', ''));
  expect(api.board).toHaveBeenCalledTimes(2);
});

it('edits a line in place and erases another after confirming', async () => {
  const dialog = await openBoard();
  fireEvent.click(rowOf('数値は出典つき').getByRole('button', { name: '編集' }));
  const form = within(dialog.getByRole('form', { name: '行を編集' }));
  fireEvent.change(form.getByRole('textbox', { name: '内容' }), { target: { value: '数値は必ず出典つき' } });
  fireEvent.click(form.getByRole('button', { name: '保存' }));
  const patch = { importance: null, class: null, kind: null, scope: null, archived: null };
  await waitFor(() => expect(api.update).toHaveBeenCalledWith(2, { ...patch, body: '数値は必ず出典つき' }));
  await waitFor(() => expect(dialog.queryByRole('form', { name: '行を編集' })).toBeNull());

  fireEvent.click(rowOf('古い方針').getByRole('button', { name: '消す' }));
  const confirm = within(screen.getByRole('dialog', { name: 'この行を黒板から消しますか？' }));
  fireEvent.click(confirm.getByRole('button', { name: '消す' }));
  await waitFor(() => expect(api.remove).toHaveBeenCalledWith(3));
  await waitFor(() => expect(notifyInfo).toHaveBeenCalledWith('黒板から消しました'));
});

it('offers a retry when the board cannot be read, and forgets the board when closed', async () => {
  api.board.mockRejectedValueOnce({ code: 'storage', message: '読めません' });
  render(<ChannelBoardButton channel={lobby} agents={agents} />);
  fireEvent.click(screen.getByRole('button', { name: '黒板' }));
  expect((await screen.findByRole('alert')).textContent).toBe('黒板を読み込めませんでした。');
  fireEvent.click(screen.getByRole('button', { name: '読み込み直す' }));
  expect(await screen.findByText(lines[0]!.body)).toBeTruthy();
  expect(useMemoryStore.getState().boards).toHaveProperty('lobby');
  fireEvent.click(screen.getByRole('button', { name: '閉じる' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(useMemoryStore.getState().boards).toEqual({});
});
