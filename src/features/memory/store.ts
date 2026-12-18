// 記憶の手帳（開いているエージェント1人分）と、チャンネルの黒板（開いているチャンネルの分だけ）。memory-changed で取り直す。
import { create } from 'zustand';
import { reportError } from '@/shared/ui';
import type { MemoryCard, MemoryCardInput, MemoryCardPatch, MemoryChanged, MemoryLedger } from '@/shared/types/domain';
import { memoryApi } from './api';

/** 手帳を開く相手（名前は見出しに使う。この feature はエージェントの一覧を読まない） */
export interface LedgerTarget {
  agentId: string;
  name: string;
}

interface MemoryStoreState {
  target: LedgerTarget | null;
  /** target の手帳。読み込むまでは null */
  ledger: MemoryLedger | null;
  ledgerFailed: boolean;
  /** channelId → 黒板（ID の昇順）。開いていない・まだ読めていないチャンネルはキーがない */
  boards: Record<string, MemoryCard[]>;
}

export const useMemoryStore = create<MemoryStoreState>()(() => ({
  target: null,
  ledger: null,
  ledgerFailed: false,
  boards: {},
}));

// 取り直しは重なる（操作の直後と memory-changed）。返事が届く順は決まっていないので、
// 手帳も黒板も、いちばん新しい要求の結果だけを使う
let requests = 0;
let ledgerRequest = 0;
/** 開いている黒板 → いちばん新しい要求の番号 */
const boardRequests = new Map<string, number>();

async function loadLedger(agentId: string): Promise<void> {
  const request = ++requests;
  ledgerRequest = request;
  // 読んでいる間に閉じた・別のエージェントを開いた・新しく読みはじめたら、結果は捨てる
  const current = () => ledgerRequest === request && useMemoryStore.getState().target?.agentId === agentId;
  try {
    const ledger = await memoryApi.ledger(agentId);
    if (current()) useMemoryStore.setState({ ledger, ledgerFailed: false });
  } catch (error) {
    if (!current()) return;
    useMemoryStore.setState({ ledgerFailed: true });
    reportError(error);
  }
}

/** 記憶の手帳を開く（エージェントの編集画面・メンバーの一覧から） */
export function openMemoryLedger(target: LedgerTarget): void {
  useMemoryStore.setState({ target, ledger: null, ledgerFailed: false });
  void loadLedger(target.agentId);
}

export function closeMemoryLedger(): void {
  useMemoryStore.setState({ target: null, ledger: null, ledgerFailed: false });
}

export function retryMemoryLedger(): void {
  const { target } = useMemoryStore.getState();
  if (target) openMemoryLedger(target);
}

/** チャンネルの黒板を読む（開いたときに呼ぶ。以後は memory-changed で取り直す）。閉じるときは closeBoard を呼ぶ */
export async function loadBoard(channelId: string): Promise<void> {
  const request = ++requests;
  boardRequests.set(channelId, request);
  const board = await memoryApi.board(channelId);
  // 読んでいる間に閉じた・新しく読みはじめたら、結果は捨てる
  if (boardRequests.get(channelId) !== request) return;
  useMemoryStore.setState((state) => ({ boards: { ...state.boards, [channelId]: board } }));
}

/** 黒板を閉じる（取り直しの対象から外し、読んだ内容を捨てる。読んでいる途中の結果も使わない） */
export function closeBoard(channelId: string): void {
  boardRequests.delete(channelId);
  useMemoryStore.setState((state) => ({
    boards: Object.fromEntries(Object.entries(state.boards).filter(([id]) => id !== channelId)),
  }));
}

/**
 * memory-changed: 開いている手帳・開いている黒板だけを取り直す。
 * agentId も channelId も null なら全体（忘却の整理）。黒板だけの変化は agentId が null で届く
 */
export function receiveMemoryChanged({ agentId, channelId }: MemoryChanged): void {
  const everything = agentId === null && channelId === null;
  const { target } = useMemoryStore.getState();
  if (target && (everything || agentId === target.agentId)) void loadLedger(target.agentId);
  const stale = [...boardRequests.keys()].filter((id) => everything || id === channelId);
  for (const id of stale) loadBoard(id).catch(reportError);
}

/** その記憶が載っている、開いている黒板（黒板の記憶でなければ null） */
function boardOf(id: number): string | null {
  const { boards } = useMemoryStore.getState();
  return Object.keys(boards).find((channelId) => boards[channelId]?.some((card) => card.id === id)) ?? null;
}

// 編集の結果は memory-changed でも届くが、押した直後に見た目が変わるよう、戻り値を待って取り直す。
// 黒板の記憶なら黒板を、そうでなければ開いている手帳を取り直す
async function refreshed<T>(work: Promise<T>, boardId: string | null): Promise<T> {
  const result = await work;
  if (boardId === null) {
    const { target } = useMemoryStore.getState();
    if (target) await loadLedger(target.agentId);
  } else if (boardRequests.has(boardId)) {
    // 変更は保存できているので、取り直しの失敗は操作の失敗にしない
    await loadBoard(boardId).catch(reportError);
  }
  return result;
}

export function addMemory(input: MemoryCardInput): Promise<MemoryCard> {
  return refreshed(memoryApi.add(input), input.kind === 'board' ? input.channelId : null);
}

/** 変える項目だけを渡す（本文・重要度・種類・刻印への昇格・範囲・氷室送り） */
export function updateMemory(id: number, patch: Partial<MemoryCardPatch>): Promise<MemoryCard> {
  const full: MemoryCardPatch = { body: null, importance: null, class: null, kind: null, scope: null, archived: null };
  return refreshed(memoryApi.update(id, { ...full, ...patch }), boardOf(id));
}

export function deleteMemory(id: number): Promise<null> {
  return refreshed(memoryApi.remove(id), boardOf(id));
}

/** 話題を含む記憶をまとめて忘れ、消した件数を返す */
export function forgetMemoryTopic(agentId: string, topic: string): Promise<number> {
  return refreshed(memoryApi.forgetTopic(agentId, topic), null);
}
