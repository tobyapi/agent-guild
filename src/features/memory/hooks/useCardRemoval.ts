import { useRef, useState } from 'react';
import { notifyInfo, reportError } from '@/shared/ui';
import type { MemoryCard } from '@/shared/types/domain';
import { deleteMemory } from '../store';
import { focusKey } from './useFocusReturn';

interface Options {
  /** 消したあとのフォーカスの置き場にする、隣の記憶（なければ null） */
  neighbourOf: (id: number) => MemoryCard | null;
  /** 隣がないときのフォーカスの置き場（data-focus-key の名前） */
  fallback: string;
  /** 消せたときの知らせ */
  doneMessage: string;
  focusAfter: (...keys: string[]) => void;
}

/** 記憶の削除（手帳と黒板で共通）: 確認 → 削除 → 知らせ。消したあとは、隣の行の削除ボタン（なければ fallback）へ */
export function useCardRemoval({ neighbourOf, fallback, doneMessage, focusAfter }: Options) {
  const [deleting, setDeleting] = useState<MemoryCard | null>(null);
  const [removing, setRemoving] = useState(false);
  // 描画を待たずに二重の削除を止める（確定ボタンの連打）
  const inFlight = useRef(false);

  const confirm = async (card: MemoryCard) => {
    inFlight.current = true;
    setRemoving(true);
    const neighbour = neighbourOf(card.id);
    try {
      await deleteMemory(card.id);
      notifyInfo(doneMessage);
      focusAfter(...(neighbour ? [focusKey.remove(neighbour.id)] : []), fallback);
      setDeleting(null);
    } catch (error) {
      reportError(error);
    }
    inFlight.current = false;
    setRemoving(false);
  };

  return {
    /** 削除を確かめている記憶（なければ null） */
    deleting,
    removing,
    askDelete: (card: MemoryCard) => setDeleting(card),
    cancelDelete: () => setDeleting(null),
    confirmDelete: () => {
      if (deleting !== null && !inFlight.current) void confirm(deleting);
    },
  };
}
