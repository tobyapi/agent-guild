// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { notifyInfo } from '@/shared/ui';
import { memoryApi } from '../api';
import { ledgerOf } from '../memory.test-support';
import { closeMemoryLedger } from '../store';
import { episode, frozen, openLedger, pinned, prepareDialogs, rowOf } from './ledger.test-support';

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
const refusal = { code: 'validation', message: '刻印の容量を超えます', field: null };

beforeEach(() => {
  prepareDialogs();
  api.ledger.mockResolvedValue(ledgerOf([pinned, episode, frozen]));
  api.update.mockResolvedValue(episode);
  api.add.mockResolvedValue(episode);
  api.remove.mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  act(() => closeMemoryLedger());
  vi.clearAllMocks();
});

it('checks an edit before sending it, and keeps the form open with the backend’s refusal', async () => {
  await openLedger();
  fireEvent.click(rowOf(episode.body).getByRole('button', { name: '編集' }));
  const form = within(screen.getByRole('form', { name: '記憶を編集' }));
  const body = form.getByRole('textbox', { name: '内容' });
  fireEvent.change(body, { target: { value: '   ' } });
  fireEvent.click(form.getByRole('button', { name: '保存' }));
  expect(form.getByText('内容を入力してください')).toBeTruthy();
  fireEvent.change(body, { target: { value: 'あ'.repeat(301) } });
  expect(form.getByText('内容は 300 文字以内にしてください')).toBeTruthy();
  fireEvent.change(body, { target: { value: '集計は\n金曜の朝 ' } });
  expect(body).toHaveProperty('value', '集計は 金曜の朝 ');
  expect(api.update).not.toHaveBeenCalled();

  api.update.mockRejectedValueOnce(refusal);
  fireEvent.click(form.getByRole('radio', { name: '教訓' }));
  fireEvent.click(form.getByRole('radio', { name: '5（高い）' }));
  fireEvent.click(form.getByRole('button', { name: '保存' }));
  const sent = { ...fullPatch, body: '集計は 金曜の朝', importance: 5, class: 'lesson' };
  await waitFor(() => expect(api.update).toHaveBeenCalledWith(episode.id, sent));
  expect((await form.findByRole('alert')).textContent).toBe(refusal.message);

  fireEvent.click(form.getByRole('button', { name: '保存' }));
  await waitFor(() => expect(screen.queryByRole('form', { name: '記憶を編集' })).toBeNull());
  expect(notifyInfo).toHaveBeenCalledWith('保存しました');
});

it('adds a pinned memory for one channel with Enter', async () => {
  await openLedger();
  fireEvent.click(screen.getByRole('button', { name: '記憶を足す' }));
  const form = within(screen.getByRole('form', { name: '記憶を足す' }));
  fireEvent.click(form.getByRole('radio', { name: '刻印' }));
  fireEvent.change(form.getByRole('combobox', { name: '範囲' }), { target: { value: 'lobby' } });
  const body = form.getByRole('textbox', { name: '内容' });
  fireEvent.change(body, { target: { value: ' 数値には出典を添える ' } });
  fireEvent.keyDown(body, { key: 'Enter' });
  const input = { agentId: 'hal', channelId: 'lobby', kind: 'core', class: 'note', importance: 3 };
  await waitFor(() => expect(api.add).toHaveBeenCalledWith({ ...input, body: '数値には出典を添える' }));
  await waitFor(() => expect(screen.queryByRole('form', { name: '記憶を足す' })).toBeNull());
  expect(notifyInfo).toHaveBeenCalledWith('記憶を足しました');
});

it('asks before deleting, quoting the memory', async () => {
  await openLedger();
  fireEvent.click(rowOf(episode.body).getByRole('button', { name: '削除' }));
  const confirm = within(screen.getByRole('dialog', { name: 'この記憶を削除しますか？' }));
  expect(confirm.getByText(episode.body)).toBeTruthy();
  expect(api.remove).not.toHaveBeenCalled();
  fireEvent.click(confirm.getByRole('button', { name: '削除する' }));
  await waitFor(() => expect(api.remove).toHaveBeenCalledWith(episode.id));
  await waitFor(() => expect(screen.queryByRole('dialog', { name: 'この記憶を削除しますか？' })).toBeNull());
  expect(notifyInfo).toHaveBeenCalledWith('記憶を削除しました');
});

it('forgets a topic after confirming, and reports the count even when nothing matched', async () => {
  await openLedger();
  const topic = screen.getByRole('textbox', { name: '話題' });
  const submit = screen.getByRole('button', { name: 'まとめて忘れる…' });
  fireEvent.change(topic, { target: { value: 'ロ' } });
  fireEvent.click(submit);
  expect(screen.getByText('話題は 2 文字以上で入力してください')).toBeTruthy();
  expect(screen.queryByRole('dialog', { name: /忘れさせますか/ })).toBeNull();

  fireEvent.change(topic, { target: { value: 'ロビー' } });
  expect(screen.getByText('1 件の記憶が当てはまります。')).toBeTruthy();
  fireEvent.click(submit);
  const confirm = within(screen.getByRole('dialog', { name: '「ロビー」の記憶を忘れさせますか？' }));
  expect(confirm.getByText('ハル の記憶のうち、「ロビー」を含む 1 件を消します。元に戻せません。')).toBeTruthy();
  api.forgetTopic.mockResolvedValueOnce(1);
  fireEvent.click(confirm.getByRole('button', { name: '忘れさせる' }));
  await waitFor(() => expect(notifyInfo).toHaveBeenCalledWith('1 件の記憶を忘れました'));
  expect(api.forgetTopic).toHaveBeenCalledWith('hal', 'ロビー');
  expect(topic).toHaveProperty('value', '');

  fireEvent.change(topic, { target: { value: '存在しない話' } });
  expect(screen.getByText('当てはまる記憶は、いまはありません。')).toBeTruthy();
  fireEvent.click(submit);
  const none = within(screen.getByRole('dialog', { name: '「存在しない話」の記憶を忘れさせますか？' }));
  api.forgetTopic.mockResolvedValueOnce(0);
  fireEvent.click(none.getByRole('button', { name: '忘れさせる' }));
  await waitFor(() => expect(notifyInfo).toHaveBeenCalledWith('「存在しない話」を含む記憶はありませんでした'));
});
