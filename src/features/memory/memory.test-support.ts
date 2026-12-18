// 記憶のテスト用の部品: 記憶1件と手帳の組み立て（既定はエピソード・全体・ふつうのメモ）
import type { MemoryCard, MemoryLedger } from '@/shared/types/domain';

export const DAY_MS = 24 * 60 * 60 * 1000;
/** 2026-12-01 09:00（ローカル時刻に関係なく固定の時刻として使う） */
export const BASE_TIME = Date.UTC(2026, 11, 1, 0, 0, 0);

export function card(overrides: Partial<MemoryCard> & Pick<MemoryCard, 'id'>): MemoryCard {
  const body = overrides.body ?? `記憶 ${overrides.id}`;
  return {
    agentId: 'hal',
    channelId: null,
    kind: 'episode',
    class: 'note',
    importance: 3,
    body,
    chars: Array.from(body).length + String(overrides.id).length + 6,
    createdAt: BASE_TIME + overrides.id * DAY_MS,
    recallCount: 0,
    lastRecalledAt: null,
    archivedAt: null,
    ...overrides,
  };
}

export function ledgerOf(cards: MemoryCard[], overrides: Partial<MemoryLedger> = {}): MemoryLedger {
  return {
    cards,
    coreLimit: 1200,
    episodeLimit: 1800,
    boardLimit: 800,
    memoryFileChars: 0,
    memoryFileLimit: 4000,
    ...overrides,
  };
}

/** 外から解決できる約束（返事の届く順を決めるテスト用） */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
