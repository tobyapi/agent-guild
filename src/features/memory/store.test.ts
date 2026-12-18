import { beforeEach, expect, it, vi } from 'vitest';
import type { MemoryCard, MemoryChanged } from '@/shared/types/domain';
import { reportError } from '@/shared/ui';
import { memoryApi } from './api';
import { card, deferred, ledgerOf } from './memory.test-support';
import {
  addMemory,
  closeBoard,
  closeMemoryLedger,
  forgetMemoryTopic,
  loadBoard,
  openMemoryLedger,
  receiveMemoryChanged,
  retryMemoryLedger,
  updateMemory,
  useMemoryStore,
} from './store';

vi.mock('./api', () => ({
  memoryApi: { ledger: vi.fn(), board: vi.fn(), add: vi.fn(), update: vi.fn(), remove: vi.fn(), forgetTopic: vi.fn() },
}));
vi.mock('@/shared/ui', () => ({ reportError: vi.fn() }));

const api = vi.mocked(memoryApi);
const hal = { agentId: 'hal', name: 'ハル' };
const halLedger = ledgerOf([card({ id: 1 })]);
const boardLine = (id: number, channelId: string): MemoryCard => card({ id, agentId: null, channelId, kind: 'board' });
/** 走っている取り直し（then の連鎖）を最後まで進める */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  closeMemoryLedger();
  for (const channelId of ['c1', 'c2', 'c3']) closeBoard(channelId);
  vi.clearAllMocks();
  api.ledger.mockResolvedValue(halLedger);
  // 黒板の行の ID はチャンネルごとに分ける（c1 → 91、c2 → 92）
  api.board.mockImplementation((channelId) => Promise.resolve([boardLine(90 + Number(channelId.slice(1)), channelId)]));
});

/** ハルの手帳と、c1・c2 の黒板を開いた状態にして、呼び出しの記録を空にする */
async function openEverything() {
  openMemoryLedger(hal);
  await loadBoard('c1');
  await loadBoard('c2');
  await settle();
  vi.clearAllMocks();
}

it('opens a ledger, and closing it clears what was read', async () => {
  openMemoryLedger(hal);
  expect(useMemoryStore.getState()).toMatchObject({ target: hal, ledger: null, ledgerFailed: false });
  await settle();
  expect(api.ledger).toHaveBeenCalledWith('hal');
  expect(useMemoryStore.getState().ledger).toEqual(halLedger);
  closeMemoryLedger();
  expect(useMemoryStore.getState()).toMatchObject({ target: null, ledger: null });
});

it('drops a ledger that arrives after the notebook was closed', async () => {
  const late = deferred<typeof halLedger>();
  api.ledger.mockReturnValueOnce(late.promise);
  openMemoryLedger(hal);
  closeMemoryLedger();
  late.resolve(halLedger);
  await settle();
  expect(useMemoryStore.getState()).toMatchObject({ target: null, ledger: null, ledgerFailed: false });
});

it('keeps only the newest answer when reloads overlap, and ignores another agent’s late answer', async () => {
  const first = deferred<typeof halLedger>();
  const second = deferred<typeof halLedger>();
  api.ledger.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  openMemoryLedger(hal);
  receiveMemoryChanged({ agentId: 'hal', channelId: null });
  const newer = ledgerOf([card({ id: 2 })]);
  second.resolve(newer);
  first.resolve(halLedger);
  await settle();
  expect(useMemoryStore.getState().ledger).toEqual(newer);

  const halLate = deferred<typeof halLedger>();
  const gearLedger = ledgerOf([card({ id: 3, agentId: 'gear' })]);
  api.ledger.mockReturnValueOnce(halLate.promise).mockResolvedValueOnce(gearLedger);
  openMemoryLedger(hal);
  openMemoryLedger({ agentId: 'gear', name: 'ギア' });
  halLate.resolve(halLedger);
  await settle();
  expect(useMemoryStore.getState().ledger).toEqual(gearLedger);
});

it('keeps the last ledger when a reload fails, and a retry starts over', async () => {
  openMemoryLedger(hal);
  await settle();
  api.ledger.mockRejectedValueOnce({ code: 'storage', message: '読めません' });
  receiveMemoryChanged({ agentId: 'hal', channelId: null });
  await settle();
  expect(useMemoryStore.getState()).toMatchObject({ ledger: halLedger, ledgerFailed: true });
  expect(reportError).toHaveBeenCalledTimes(1);
  retryMemoryLedger();
  expect(useMemoryStore.getState()).toMatchObject({ ledger: null, ledgerFailed: false });
  await settle();
  expect(useMemoryStore.getState()).toMatchObject({ ledger: halLedger, ledgerFailed: false });
});

const reloads: Array<[string, MemoryChanged, number, string[]]> = [
  ['its owner', { agentId: 'hal', channelId: null }, 1, []],
  ['another agent', { agentId: 'gear', channelId: null }, 0, []],
  ['one open board', { agentId: null, channelId: 'c1' }, 0, ['c1']],
  ['its owner and a board (an agent’s reply)', { agentId: 'hal', channelId: 'c2' }, 1, ['c2']],
  ['a board that is not open', { agentId: null, channelId: 'c3' }, 0, []],
  ['everything (the forgetting sweep)', { agentId: null, channelId: null }, 1, ['c1', 'c2']],
];

it.each(reloads)('memory-changed for %s reloads only what is open and affected', async (_, event, ledgers, boards) => {
  await openEverything();
  receiveMemoryChanged(event);
  await settle();
  expect(api.ledger).toHaveBeenCalledTimes(ledgers);
  expect(api.board.mock.calls.map(([channelId]) => channelId)).toEqual(boards);
});

it('reloads nothing for the notebook when it is closed', async () => {
  await openEverything();
  closeMemoryLedger();
  receiveMemoryChanged({ agentId: null, channelId: null });
  await settle();
  expect(api.ledger).not.toHaveBeenCalled();
  expect(api.board).toHaveBeenCalledTimes(2);
});

it('drops a board that arrives after the board was closed', async () => {
  const late = deferred<MemoryCard[]>();
  api.board.mockReturnValueOnce(late.promise);
  const loading = loadBoard('c1');
  closeBoard('c1');
  late.resolve([boardLine(1, 'c1')]);
  await loading;
  expect(useMemoryStore.getState().boards).toEqual({});
  receiveMemoryChanged({ agentId: null, channelId: 'c1' });
  expect(api.board).toHaveBeenCalledTimes(1);
});

it('sends a full patch and reloads the notebook, or the open board the card is on', async () => {
  await openEverything();
  api.update.mockResolvedValue(card({ id: 1 }));
  await updateMemory(1, { kind: 'core' });
  expect(api.update).toHaveBeenCalledWith(1, {
    body: null,
    importance: null,
    class: null,
    kind: 'core',
    scope: null,
    archived: null,
  });
  expect(api.ledger).toHaveBeenCalledTimes(1);
  expect(api.board).not.toHaveBeenCalled();

  api.update.mockResolvedValue(boardLine(92, 'c2'));
  await updateMemory(92, { body: '金曜までに出す' });
  expect(api.ledger).toHaveBeenCalledTimes(1);
  expect(api.board).toHaveBeenCalledWith('c2');
});

it('reloads the board a new line was written on, and a failed reload does not fail the write', async () => {
  await openEverything();
  const written = boardLine(95, 'c1');
  api.add.mockResolvedValue(written);
  api.board.mockRejectedValueOnce({ code: 'storage', message: '読めません' });
  const input = { agentId: null, channelId: 'c1', kind: 'board' as const, class: 'note' as const, importance: 3 };
  await expect(addMemory({ ...input, body: '方針を決めた' })).resolves.toEqual(written);
  expect(api.board).toHaveBeenCalledWith('c1');
  expect(api.ledger).not.toHaveBeenCalled();
  expect(reportError).toHaveBeenCalledTimes(1);
});

it('forgets a topic, returns the count and reloads the notebook', async () => {
  await openEverything();
  api.forgetTopic.mockResolvedValue(2);
  await expect(forgetMemoryTopic('hal', 'ロビー')).resolves.toBe(2);
  expect(api.forgetTopic).toHaveBeenCalledWith('hal', 'ロビー');
  expect(api.ledger).toHaveBeenCalledWith('hal');
});
