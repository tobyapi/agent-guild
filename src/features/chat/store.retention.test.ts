import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyChannelsSnapshot, deleteChannel, selectChannel } from '@/features/channels';
import type { Channel, Message } from '@/shared/types/domain';
import { reportError } from '@/shared/ui';
import { chatApi } from './api';
import { message } from './model/choiceFixtures.test-support';
import { loadLatest, loadOlder, loadThroughMessage, receiveMessage, useChatStore } from './store';

vi.mock('@/features/channels/api', () => ({ channelsApi: { remove: vi.fn().mockResolvedValue(null) } }));
vi.mock('@/shared/ui', async (original) => ({ ...(await original<object>()), reportError: vi.fn() }));

const rooms: Channel[] = ['a', 'b', 'c'].map((id) => ({
  id,
  name: id,
  topic: '',
  icon: '',
  isLobby: false,
  memberIds: ['me', 'agent-a'],
  createdAt: 0,
  roles: [],
}));
const log = (id = 'a') => useChatStore.getState().logs[id];
const row = (seq: number, channelId = 'a') =>
  message({ id: 'm' + seq, seq, channelId, createdAt: seq, content: '発言' + seq });
const rows = (n: number, start = 1) => Array.from({ length: n }, (_, i) => row(i + start));

function delayPage() {
  let succeed!: (items: Message[]) => void;
  let fail!: (error: Error) => void;
  const response = new Promise<Message[]>((resolve, reject) => {
    succeed = resolve;
    fail = reject;
  });
  vi.spyOn(chatApi, 'list').mockReturnValueOnce(response);
  return (failure: boolean, page = rows(50)) => (failure ? fail(new Error('削除前の要求')) : succeed(page));
}

beforeEach(() => applyChannelsSnapshot(rooms));
afterEach(() => {
  applyChannelsSnapshot([]);
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

async function loadRooms() {
  const history = new Map(
    rooms.map(({ id }, i) => [id, Array.from({ length: 5000 }, (_, j) => row(j * 3 + i + 1, id))]),
  );
  const list = vi.spyOn(chatApi, 'list').mockImplementation((id, before, limit) =>
    Promise.resolve(
      history
        .get(id)!
        .filter((m) => before === null || m.seq < before)
        .slice(-limit),
    ),
  );
  for (const { id } of rooms) {
    selectChannel(id);
    expect(await loadThroughMessage(id, history.get(id)![0]!.id, () => true)).toBe(true);
    await loadOlder(id);
    expect(log(id)?.hasMore).toBe(false);
    expect(log(id)?.messages.map((m) => m.id)).toEqual(history.get(id)!.map((m) => m.id));
  }
  expect(list).toHaveBeenCalledTimes(303);
  return { history, list };
}

it('3室を切り替え、離脱中も新着を含む最新150件だけを保持し、実際の先頭seqから過去を復元する', async () => {
  const { history, list } = await loadRooms();
  const active = log('c');
  const recent = history.get('a')!;
  for (let i = 0; i < 170; i++) {
    const next = row(15001 + i * 3);
    recent.push(next);
    receiveMessage(next);
    receiveMessage(next);
    expect(log()?.messages).toHaveLength(150);
  }
  expect(log()?.messages).toEqual(recent.slice(-150));
  expect(log('b')?.messages).toEqual(history.get('b')!.slice(-150));
  expect(log('c')).toBe(active);
  for (let i = 0; i < 10; i++) for (const { id } of rooms) selectChannel(id);
  selectChannel('a');
  await loadLatest('a');
  expect(list).toHaveBeenCalledTimes(303);
  receiveMessage(recent[0]!); // 離脱前の発言の再配送で先頭を飛ばさない
  expect(log()?.messages).toEqual(recent.slice(-150));
  const cursor = recent.at(-150)!.seq;
  await loadOlder('a');
  expect(list).toHaveBeenLastCalledWith('a', cursor, 50);
  expect(await loadThroughMessage('a', 'm1', () => true)).toBe(true);
  expect(log()?.messages.map((m) => m.id)).toEqual(recent.map((m) => m.id));
  expect(log()?.hasMore).toBe(false);
  await loadOlder('a');
  expect(list).toHaveBeenCalledTimes(404);
  await deleteChannel('b');
  expect(log('b')).toBeUndefined();
  expect(log()?.messages).toHaveLength(5170);
});

it.each([false, true])(
  '初回取得中に削除し、待機を解く。同じIDの再取得も古い応答と区別する（失敗 %s）',
  async (failure) => {
    const release = delayPage();
    const pending = loadLatest('a');
    const waiter = loadThroughMessage('a', 'm1', () => true);
    await Promise.resolve();
    await deleteChannel('a');
    await pending;
    expect(await waiter).toBe(false);
    receiveMessage(row(12));
    await loadLatest('a');
    expect(log()).toBeUndefined();
    expect(chatApi.list).toHaveBeenCalledOnce();
    applyChannelsSnapshot(rooms);
    selectChannel('a');
    vi.mocked(chatApi.list).mockResolvedValueOnce([row(100)]);
    const fresh = loadLatest('a');
    release(failure);
    await fresh;
    expect(log()).toMatchObject({ status: 'ready', messages: [{ id: 'm100' }], liveAfterSeq: 100 });
    expect(reportError).not.toHaveBeenCalled();
  },
);

it.each([false, true])('過去の取得中に一覧から消えたチャンネルは復活しない（失敗 %s）', async (failure) => {
  vi.spyOn(chatApi, 'list').mockResolvedValueOnce(rows(50, 51));
  await loadLatest('a');
  const release = delayPage();
  const pending = loadOlder('a');
  applyChannelsSnapshot(rooms.slice(1));
  await pending;
  release(failure);
  await Promise.resolve();
  expect(log()).toBeUndefined();
  expect(reportError).not.toHaveBeenCalled();
});

it('遡り中に離脱してすぐ戻っても、切り詰め前のページをつながない', async () => {
  const list = vi
    .spyOn(chatApi, 'list')
    .mockImplementation((_, before) => Promise.resolve(rows(50, (before ?? 251) - 50)));
  await loadLatest('a');
  for (let i = 0; i < 3; i++) await loadOlder('a');
  const release = delayPage();
  const old = loadOlder('a');
  expect(list).toHaveBeenLastCalledWith('a', 51, 50);
  selectChannel('b');
  await old;
  expect(log()?.loadingOlder).toBe(false);
  selectChannel('a');
  const fresh = loadOlder('a');
  release(false);
  await fresh;
  expect(list).toHaveBeenLastCalledWith('a', 101, 50);
  expect(log()?.messages).toEqual(rows(200, 51));
  expect(log()?.liveAfterSeq).toBe(250);
});

it.each([false, true])('初回取得中に離脱し150件を超えても過去を復元できる（応答前に復帰 %s）', async (back) => {
  const release = delayPage();
  const started = loadLatest('a');
  selectChannel('c');
  for (const m of rows(161, 4)) receiveMessage(m);
  if (back) selectChannel('a');
  release(false, rows(3));
  await started;
  expect(log()?.messages).toEqual(rows(150, 15));
  expect(log()?.hasMore).toBe(true);
  selectChannel('a');
  vi.mocked(chatApi.list).mockResolvedValueOnce(rows(14, 1));
  await loadOlder('a');
  expect(chatApi.list).toHaveBeenLastCalledWith('a', 15, 50);
  expect(log()?.messages).toEqual(rows(164, 1));
});

it('150件ちょうどでは履歴を変えず、151件目で初めて遡りを有効にする', async () => {
  const list = vi.spyOn(chatApi, 'list').mockResolvedValue([]);
  await loadLatest('a');
  for (const m of rows(150)) receiveMessage(m);
  const current = log();
  selectChannel('b');
  expect(log()).toBe(current);
  expect(log()?.hasMore).toBe(false);
  receiveMessage(row(151));
  expect(log()?.hasMore).toBe(true);
  expect(log()?.messages[0]?.seq).toBe(2);
  await loadOlder('a');
  expect(list).toHaveBeenCalledOnce();
});

it('削除されていない部屋の読み込み失敗は通知して再試行できる', async () => {
  const error = new Error('読込失敗');
  const list = vi
    .spyOn(chatApi, 'list')
    .mockRejectedValueOnce(error)
    .mockResolvedValueOnce(rows(50, 2))
    .mockRejectedValueOnce(error)
    .mockResolvedValueOnce([row(1)]);
  await loadLatest('a');
  expect(log()?.status).toBe('error');
  await loadLatest('a');
  expect(log()?.status).toBe('ready');
  await loadOlder('a');
  expect(log()).toMatchObject({ loadingOlder: false, hasMore: true });
  await loadOlder('a');
  expect(log()?.messages).toEqual(rows(51));
  expect(list).toHaveBeenCalledTimes(4);
  expect(reportError).toHaveBeenCalledTimes(2);
});
