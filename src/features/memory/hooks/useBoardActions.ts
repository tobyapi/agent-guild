import { useState } from 'react';
import type { MemoryCard } from '@/shared/types/domain';
import { tBoard } from '../i18n/board';
import { lineNeighbour } from '../model/board';
import { useCardRemoval } from './useCardRemoval';
import { focusKey, useFocusReturn } from './useFocusReturn';

/** 黒板の行の操作: その場で直す（1行ずつ）・消す（確認つき。消したら隣の行か、書き足す欄へフォーカス） */
export function useBoardActions(lines: readonly MemoryCard[]) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const focusAfter = useFocusReturn();
  const removal = useCardRemoval({
    neighbourOf: (id) => lineNeighbour(lines, id),
    fallback: focusKey.boardAdd,
    doneMessage: tBoard('deleted'),
    focusAfter,
  });
  return {
    ...removal,
    /** その場で直している行（なければ null） */
    editingId,
    openEdit: (line: MemoryCard) => setEditingId(line.id),
    /** 直すのをやめて（保存できたときも）、編集のボタンへフォーカスを戻す */
    closeEdit: () => {
      if (editingId !== null) focusAfter(focusKey.edit(editingId));
      setEditingId(null);
    },
  };
}

export type BoardActions = ReturnType<typeof useBoardActions>;
