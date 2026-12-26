// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import { SYSTEM_ID, type CliUpdateReport } from '@/shared/types/domain';
import { chatApi } from '../api';
import { useCliUpdateStore } from '../cliUpdateStore';
import { message } from '../model/choiceFixtures.test-support';
import type { ChoiceGate } from '../model/choiceRead';
import { useChatStore } from '../store';
import { CliUpdateBlock } from './CliUpdateBlock';

const runtime = vi.hoisted(() => ({ backends: [] as unknown[] }));
vi.mock('@/features/runtime', () => ({ useBackends: () => runtime.backends }));

const show = (gate: ChoiceGate = 'closed', messageId = 'm') => (
  <CliUpdateBlock signal="claude-update" gate={gate} channelId="c" messageId={messageId} />
);
const button = () => screen.getByRole<HTMLButtonElement>('button');
const press = () =>
  act(() => {
    fireEvent.click(button());
    return Promise.resolve();
  });

/** 終わらせるまで待つ更新 */
function pendingUpdate() {
  let finish!: (report: CliUpdateReport) => void;
  const update = vi
    .spyOn(chatApi, 'updateCli')
    .mockImplementation(() => new Promise<CliUpdateReport>((resolve) => (finish = resolve)));
  return {
    update,
    finish: (report: CliUpdateReport) =>
      act(() => {
        finish(report);
        return Promise.resolve();
      }),
  };
}

beforeEach(() => {
  applyLanguage('ja');
  runtime.backends = [
    { id: 'other', setup: {} },
    { id: 'claude', setup: { update: { cli: 'Claude Code', signal: 'claude-update' } } },
  ];
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useCliUpdateStore.setState({ running: null, reports: {} });
  useChatStore.setState({ logs: {} });
});

it('出しただけでは動かず、押したときだけ、発言とバックエンドの ID で更新を頼む', async () => {
  const { update, finish } = pendingUpdate();
  render(show());
  expect(button().textContent).toBe('Claude Code を更新');
  expect(update).not.toHaveBeenCalled();
  await press();
  expect(update.mock.calls).toEqual([['c', 'm', 'claude']]);
  expect(button().textContent).toBe('Claude Code を更新しています…');
  expect(button().disabled).toBe(true);
  expect(screen.getByRole('status').textContent).toContain('アプリは閉じないでください');
  await press();
  expect(update).toHaveBeenCalledTimes(1);
  await finish({ status: 'updated', message: '2.1.319 → 2.1.358' });
  expect(button().textContent).toBe('Claude Code の更新は完了しました');
  expect(button().disabled).toBe(true);
  expect(screen.getByRole('status').textContent).toBe('2.1.319 → 2.1.358');
});

it('更新中は、ほかの発言のボタンも押せない', async () => {
  const { update, finish } = pendingUpdate();
  render(show());
  await press();
  cleanup();
  render(show('closed', 'another'));
  expect(button().disabled).toBe(true);
  await finish({ status: 'latest', message: '最新' });
  expect(button().disabled).toBe(false);
  expect(update).toHaveBeenCalledTimes(1);
});

it('失敗と、使用中で始めなかったときは、理由を出して押し直せる', async () => {
  const update = vi.spyOn(chatApi, 'updateCli').mockResolvedValueOnce({ status: 'busy', message: '作業中です' });
  render(show());
  await press();
  expect(screen.getByRole('status').textContent).toBe('作業中です');
  expect(button().textContent).toBe('Claude Code を更新');
  update.mockRejectedValueOnce(new Error('つながりません'));
  await press();
  expect(button().textContent).toBe('Claude Code をもう一度更新');
  expect(screen.getByRole('status').textContent).toContain('つながりません');
  expect(button().disabled).toBe(false);
});

it('お知らせの返信があれば、開き直しても完了のまま押せない', () => {
  const messages = [message({ id: 'm' }), message({ authorId: SYSTEM_ID, kind: 'system', replyToId: 'm' })];
  useChatStore.setState({ logs: { c: { messages } } } as never);
  render(show());
  expect(button().textContent).toBe('Claude Code の更新は完了しました');
  expect(button().disabled).toBe(true);
});

it.each(['deleted', 'outside', 'archived'] as const)('%s の発言では押せない', (gate) => {
  render(show(gate));
  expect(button().disabled).toBe(true);
  expect(screen.getByRole('status').textContent).not.toBe('');
});

it('更新を申告しているバックエンドがなければ、ボタンを出さない', () => {
  runtime.backends = [];
  render(show());
  expect(screen.queryByRole('button')).toBeNull();
});
