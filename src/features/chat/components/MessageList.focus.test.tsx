// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyAgentsSnapshot } from '@/features/agents';
import { createSeedState } from '@/shared/api/mock/seed';
import { chatApi } from '../api';
import { useDelegationStore } from '../delegationStore';
import { message } from '../model/choiceFixtures.test-support';
import { useChatStore } from '../store';
import { expectImagesReleased, nearby, revoke, stubImageEnvironment } from './MessageImages.test-support';
import { MessageList } from './MessageList';

const seed = createSeedState(0, null, false);
const agent = { ...seed.agents[0]!, id: 'agent-a' };
const channel = { ...seed.channels[0]!, id: 'c', memberIds: ['me', agent.id] };

beforeEach(() => {
  stubImageEnvironment();
  vi.spyOn(chatApi, 'attachment').mockResolvedValue('data:image/png;base64,YQ==');
  vi.spyOn(chatApi, 'localImage').mockResolvedValue({ status: 'ok', mime: 'image/png', base64: 'YQ==' });
  applyAgentsSnapshot([agent], []);
  useDelegationStore.setState({ loaded: { c: true } });
});

afterEach(() => {
  cleanup();
  expectImagesReleased();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  useChatStore.setState({ logs: {} });
  useDelegationStore.setState({ loaded: {}, byId: {} });
  applyAgentsSnapshot([], []);
});

async function focusDistantImage(local: boolean) {
  const messages = Array.from({ length: 99 }, (_, i) => message({ seq: i + 1, content: '発言' + i }));
  const image = { id: 'pic', name: 'test.png', mediaType: 'image/png', size: 1 };
  messages.push(
    message({ seq: 100, content: local ? '![test.png](work/test.png)' : '', attachments: local ? [] : [image] }),
  );
  const log = { messages, status: 'ready' as const, hasMore: false, loadingOlder: false, liveAfterSeq: 100 };
  useChatStore.setState({ logs: { c: log } });
  render(<MessageList channel={channel} />);
  await nearby(true);
  const img = await screen.findByAltText('test.png');
  const thumb = img.closest('button')!;
  act(() => thumb.focus());
  const scroller = screen.getByRole('log').parentElement!;
  Object.defineProperties(scroller, { clientHeight: { value: 320 }, scrollHeight: { value: 6400 } });
  scroller.scrollTop = 40 * 64;
  fireEvent.scroll(scroller);
  await nearby(false);
  expect(screen.queryByText('発言98')).toBeNull();
  expect(document.activeElement).toBe(thumb);
  return { thumb, src: img.getAttribute('src') };
}

it.each(['添付', 'ローカル'])('別のタブに移っても画面外の画像を保持し、戻って離れたら解放する（%s）', async (kind) => {
  const { thumb, src } = await focusDistantImage(kind === 'ローカル');
  // Edge のタブ切替では activeElement は元のボタンのまま focusout が届く。
  const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
  fireEvent.focusOut(thumb, { relatedTarget: null });
  expect(thumb.isConnected).toBe(true);
  expect(thumb.disabled).toBe(false);
  expect(thumb.querySelector('img')?.getAttribute('src')).toBe(src);
  expect(revoke).not.toHaveBeenCalled();
  focus.mockReturnValue(true);
  fireEvent.focusIn(thumb);
  expect(document.activeElement).toBe(thumb);
  act(() => thumb.blur());
  expect(thumb.isConnected).toBe(false);
  expect(revoke).toHaveBeenCalledWith(src);
});

it('移動先がなくても実際にボタンを離れたら画面外の行と画像を解放する', async () => {
  const { thumb, src } = await focusDistantImage(false);
  vi.spyOn(document, 'hasFocus').mockReturnValue(false);
  act(() => thumb.blur());
  expect(document.activeElement).toBe(document.body);
  expect(thumb.isConnected).toBe(false);
  expect(revoke).toHaveBeenCalledWith(src);
});
