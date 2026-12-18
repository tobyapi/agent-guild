import { useState } from 'react';
import type { MemoryCard, MemoryCardPatch } from '@/shared/types/domain';
import { t } from '../i18n';
import { neighbourOf } from '../model/ledger';
import type { LedgerSections } from '../model/ledger';
import { nearbyProblem } from '../problem';
import { updateMemory } from '../store';
import { useCardRemoval } from './useCardRemoval';
import { focusKey, useFocusReturn } from './useFocusReturn';

/** 一覧の中に開く作業の場所（1つずつ）: 記憶を足す・記憶を直す */
export type LedgerPanel = { type: 'add' } | { type: 'edit'; id: number };

/** 行のそばに出す失敗 */
export interface CardProblem {
  id: number;
  message: string;
}

/** 刻印にする・刻印から外す（氷室の記憶を刻印にするときは、氷室からも戻す） */
export function pinPatch(card: MemoryCard): Partial<MemoryCardPatch> {
  if (card.kind === 'core') return { kind: 'episode' };
  return card.archivedAt === null ? { kind: 'core' } : { kind: 'core', archived: false };
}

function scopePatch(channelId: string | null): Partial<MemoryCardPatch> {
  return { scope: channelId === null ? { type: 'global' } : { type: 'channel', channelId } };
}

/**
 * 手帳の一覧の操作: 行の上の操作（刻印・範囲・氷室）・作業の場所（足す・直す）の開閉・削除。
 * 行の上の操作は1つずつ走らせる。走っている間はその行の操作要素だけを無効にし、ほかの行の操作は受け付けない
 */
export function useLedgerActions(sections: LedgerSections) {
  const [panel, setPanel] = useState<LedgerPanel | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [problem, setProblem] = useState<CardProblem | null>(null);
  const focusAfter = useFocusReturn();
  const removal = useCardRemoval({
    neighbourOf: (id) => neighbourOf(sections, id),
    fallback: focusKey.add,
    doneMessage: t('deleted'),
    focusAfter,
  });

  const change = async (card: MemoryCard, patch: Partial<MemoryCardPatch>, ...focus: string[]) => {
    if (busyId !== null) return;
    setBusyId(card.id);
    setProblem(null);
    let message: string | null = null;
    try {
      await updateMemory(card.id, patch);
    } catch (error) {
      message = nearbyProblem(error);
    }
    // 行が別の区画へ移ると押したボタンは消えるので、同じ記憶の同じ操作の場所へフォーカスを戻す
    focusAfter(...focus);
    setProblem(message === null ? null : { id: card.id, message });
    setBusyId(null);
  };

  return {
    ...removal,
    panel,
    /** 操作が走っている記憶の ID（なければ null） */
    busyId,
    problem,
    openAdd: () => setPanel({ type: 'add' }),
    openEdit: (card: MemoryCard) => setPanel({ type: 'edit', id: card.id }),
    /** 作業の場所を閉じて、開いたボタンへフォーカスを戻す */
    closePanel: () => {
      if (panel !== null) focusAfter(panel.type === 'add' ? focusKey.add : focusKey.edit(panel.id));
      setPanel(null);
    },
    togglePin: (card: MemoryCard) => void change(card, pinPatch(card), focusKey.pin(card.id)),
    /** 氷室へ送る・氷室から戻す（氷室へ送れるのはエピソードだけ。氷室が畳んであれば、その見出しへフォーカスを置く） */
    toggleArchive: (card: MemoryCard) =>
      void change(card, { archived: card.archivedAt === null }, focusKey.shelve(card.id), focusKey.archive),
    moveScope: (card: MemoryCard, channelId: string | null) =>
      void change(card, scopePatch(channelId), focusKey.scope(card.id)),
  };
}

export type LedgerActions = ReturnType<typeof useLedgerActions>;
