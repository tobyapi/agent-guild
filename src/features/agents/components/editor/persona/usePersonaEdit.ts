import { useCallback, useLayoutEffect, useRef } from 'react';
import type { Persona } from '@/shared/types/domain';
import type { DraftUpdate } from '../../../model/draft';

/** 人格の一部を変える（いまの人格から次の人格を作る関数を渡す） */
export type PersonaEdit = (change: (current: Persona) => Persona) => void;

/**
 * 人格の一部だけを変える関数。保存の流れは update('persona', 次の人格) のまま。
 * 描き直しても同じ関数なので、層ごとの memo がほかの欄の打鍵で描き直されない（最新の人格は描いたあとに覚える）
 */
export function usePersonaEdit(persona: Persona, update: DraftUpdate): PersonaEdit {
  const latest = useRef(persona);
  useLayoutEffect(() => {
    latest.current = persona;
  }, [persona]);
  return useCallback(
    (change) => {
      const next = change(latest.current);
      // 描き直す前に続けて変えても、前の変更を消さない
      latest.current = next;
      update('persona', next);
    },
    [update],
  );
}
