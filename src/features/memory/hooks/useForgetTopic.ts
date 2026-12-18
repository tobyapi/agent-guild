import { useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { notifyInfo } from '@/shared/ui';
import type { MemoryCard } from '@/shared/types/domain';
import { t } from '../i18n';
import { topicMatches, topicProblem } from '../model/validation';
import { nearbyProblem } from '../problem';
import { forgetMemoryTopic } from '../store';

/**
 * 「この話題の記憶をまとめて忘れる」: 話題の入力 → 確認（いまの手帳で当たる件数を添える）→ 忘れる → 消した件数を知らせる。
 * 話題の問題は、初回は入力欄を離れたときか送信したときに出し、以後は打つたびに更新する
 */
export function useForgetTopic(agentId: string, cards: readonly MemoryCard[]) {
  const [topic, setTopic] = useState('');
  const [checked, setChecked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [forgetting, setForgetting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  // 描画を待たずに二重の実行を止める（確定ボタンの連打）
  const inFlight = useRef(false);
  /** 話題の入力欄を包む要素の id（共通の入力部品は ref を受け取らないので、中の入力欄を探してフォーカスする） */
  const fieldId = useId();
  const word = topic.trim();
  const problem = topicProblem(topic);

  const forget = async () => {
    inFlight.current = true;
    setForgetting(true);
    try {
      const count = await forgetMemoryTopic(agentId, word);
      notifyInfo(count === 0 ? t('forgottenNone', { topic: word }) : t('forgotten', { count }));
      setTopic('');
      setChecked(false);
    } catch (error) {
      setFormError(nearbyProblem(error));
    }
    setConfirming(false);
    inFlight.current = false;
    setForgetting(false);
  };

  return {
    topic,
    /** 前後の空白を除いた話題（確認と知らせに使う） */
    word,
    /** いまの手帳で当たる件数（話題が短すぎるあいだは null） */
    matches: problem === null ? topicMatches(cards, topic).length : null,
    error: checked ? problem : null,
    formError,
    confirming,
    forgetting,
    fieldId,
    setTopic: (value: string) => {
      setTopic(value);
      setFormError(null);
    },
    onBlur: () => {
      if (word !== '') setChecked(true);
    },
    onSubmit: (event: FormEvent) => {
      event.preventDefault();
      setChecked(true);
      if (problem !== null) {
        document.getElementById(fieldId)?.querySelector('input')?.focus();
        return;
      }
      setFormError(null);
      setConfirming(true);
    },
    confirm: () => {
      if (!inFlight.current) void forget();
    },
    cancel: () => setConfirming(false),
  };
}
