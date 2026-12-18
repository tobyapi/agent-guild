import { useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { bodyProblem, singleLine } from '../model/validation';
import { nearbyProblem } from '../problem';

interface Options<D extends { body: string }> {
  initial: D;
  /** 保存する（本文は前後の空白を削って渡す）。失敗は投げる */
  save: (draft: D) => Promise<unknown>;
  /** 保存できたあと（フォームを閉じる、など） */
  onSaved?: () => void;
  /** 保存できたら下書きを最初の状態に戻し、本文へフォーカスを戻す（続けて書き足す入力欄） */
  again?: boolean;
}

/**
 * 記憶を足す・直すフォームの状態（手帳と黒板で共通）: 下書き・送る前の検査・保存中・保存で返ってきた問題。
 * 本文は1行なので、Enter は送信に使う（変換中の Enter は除く）。エラーのときは本文にフォーカスを戻す
 */
export function useCardForm<D extends { body: string }>({ initial, save, onSaved, again }: Options<D>) {
  const [draft, setDraft] = useState(initial);
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  /** 本文の入力欄を包む要素の id（共通の入力部品は ref を受け取らないので、中の入力欄を探してフォーカスする） */
  const bodyFieldId = useId();
  // 描画を待たずに二重の送信を止める（Enter の連打など）
  const inFlight = useRef(false);
  const problem = bodyProblem(draft.body);
  const focusBody = () => document.getElementById(bodyFieldId)?.querySelector<HTMLElement>('textarea, input')?.focus();

  const update = (patch: Partial<D>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setFormError(null);
  };

  const submit = async () => {
    setChecked(true);
    if (problem !== null) {
      focusBody();
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setFormError(null);
    try {
      await save({ ...draft, body: draft.body.trim() });
      if (again) {
        setDraft(initial);
        setChecked(false);
        focusBody();
      }
      onSaved?.();
    } catch (error) {
      setFormError(nearbyProblem(error));
      focusBody();
    }
    inFlight.current = false;
    setSaving(false);
  };

  return {
    draft,
    update,
    /** 本文を入れる（貼り付けた改行やタブは空白に直す） */
    setBody: (value: string) => {
      setDraft((current) => ({ ...current, body: singleLine(value) }));
      setFormError(null);
    },
    /** 本文の問題。初回は入力欄を離れたときか送信したときに出し、以後は打つたびに更新する */
    bodyError: checked ? problem : null,
    /** 保存で返ってきた問題（どの入力のことかは分からないので、フォームの先頭に出す） */
    formError,
    saving,
    bodyFieldId,
    // 空のまま離れたときは出さない（開いてすぐ「キャンセル」を押すと、エラーの行でボタンが動いて押し損なう）
    onBodyBlur: () => {
      if (draft.body.trim() !== '') setChecked(true);
    },
    onBodyKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      event.preventDefault();
      void submit();
    },
    onSubmit: (event: FormEvent) => {
      event.preventDefault();
      void submit();
    },
  };
}

export type CardForm<D extends { body: string }> = ReturnType<typeof useCardForm<D>>;
