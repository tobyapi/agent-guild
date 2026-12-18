// 記憶の手帳のコンポーネントテスト用の部品（memoryApi のモックは各テストファイルで vi.mock する）
import { act, render, screen, within } from '@testing-library/react';
import { applyLanguage } from '@/shared/i18n';
import { BASE_TIME, card, DAY_MS } from '../memory.test-support';
import { openMemoryLedger } from '../store';
import { MemoryLedgerDialog } from './MemoryLedgerDialog';

export const channels = [{ id: 'lobby', name: 'ロビー' }];
export const hal = { agentId: 'hal', name: 'ハル' };
export const pinned = card({ id: 1, kind: 'core', importance: 5, body: '結論から話す' });
export const episode = card({
  id: 2,
  body: 'ロビーの集計は金曜',
  channelId: 'lobby',
  recallCount: 2,
  lastRecalledAt: BASE_TIME + 3 * DAY_MS,
});
export const frozen = card({ id: 3, body: '古い手順', archivedAt: BASE_TIME + 4 * DAY_MS });

/** 言語を日本語にし、jsdom にない <dialog>.showModal を open 属性で代える */
export function prepareDialogs(): void {
  applyLanguage('ja');
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
}

/** ハルの手帳を開き、ダイアログを返す（ready の本文が出るまで待つ） */
export async function openLedger(ready = pinned.body) {
  render(<MemoryLedgerDialog channels={channels} />);
  act(() => openMemoryLedger(hal));
  const dialog = await screen.findByRole('dialog', { name: 'ハル の記憶の手帳' });
  if (ready) await within(dialog).findByText(ready);
  return within(dialog);
}

/** 本文から、その記憶の行を引く */
export function rowOf(body: string) {
  const row = screen.getByText(body).closest('li');
  if (!row) throw new Error(`「${body}」の行がありません`);
  return within(row);
}
