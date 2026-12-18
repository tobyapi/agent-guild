import { useCallback, useEffect, useRef } from 'react';

/** フォーカスの戻り先の名前（操作要素の data-focus-key に付ける） */
export const focusKey = {
  /** 「記憶を足す」のボタン */
  add: 'memory-add',
  /** 氷室の見出し（畳んであると、中の行にはフォーカスできない） */
  archive: 'memory-archive',
  /** 黒板に書き足す入力欄 */
  boardAdd: 'memory-board-add',
  pin: (id: number) => `memory-pin-${id}`,
  edit: (id: number) => `memory-edit-${id}`,
  /** 氷室へ送る・氷室から戻す（同じ場所のボタン） */
  shelve: (id: number) => `memory-shelve-${id}`,
  remove: (id: number) => `memory-remove-${id}`,
  scope: (id: number) => `memory-scope-${id}`,
};

/** フォーカスの置き場がなくなっている（消えた要素にあった・ダイアログの枠に落ちた） */
function focusLost(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body || active instanceof HTMLDialogElement;
}

/**
 * 操作のあとでフォーカスの置き場が消えたとき（行が別の区画へ移った・フォームを閉じた・操作の間だけ無効になった）に、
 * 次の描画のあとで、候補のうち最初にフォーカスできるものへ戻す。フォーカスが残っていれば何もしない。
 * 返す関数は、画面が落ち着く状態の更新と同じ処理の中で呼ぶ（その更新の描画のあとに戻す）
 */
export function useFocusReturn(): (...keys: string[]) => void {
  const pending = useRef<readonly string[] | null>(null);
  useEffect(() => {
    const keys = pending.current;
    if (keys === null) return;
    pending.current = null;
    if (!focusLost()) return;
    for (const key of keys) {
      const target = document.querySelector<HTMLElement>(`[data-focus-key="${key}"]`);
      target?.focus();
      if (target !== null && document.activeElement === target) return;
    }
  });
  return useCallback((...keys: string[]) => {
    pending.current = keys;
  }, []);
}
