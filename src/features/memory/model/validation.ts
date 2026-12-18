// 記憶の入力の検査（Rust の valid_body・forget_topic と同じ規則を、送る前に確かめる。メッセージはいまの言語で返す）
import { textLength } from '@/shared/lib/validation';
import type { MemoryCard, MemoryClass } from '@/shared/types/domain';
import { t } from '../i18n';
import { BODY_MAX, DEFAULT_IMPORTANCE, IMPORTANCE_MAX, IMPORTANCE_MIN, TOPIC_MIN } from './limits';

/** 手帳から足す・直すときの下書き */
export interface CardDraft {
  body: string;
  class: MemoryClass;
  /** 1〜5 */
  importance: number;
  /** 刻印にするか、エピソードにするか（足すときだけ選ぶ） */
  kind: 'core' | 'episode';
  /** 範囲（null は全体。足すときだけ選ぶ） */
  channelId: string | null;
}

export const MEMORY_CLASSES: readonly MemoryClass[] = ['scratch', 'note', 'lesson'];

export const IMPORTANCE_LEVELS: readonly number[] = Array.from(
  { length: IMPORTANCE_MAX - IMPORTANCE_MIN + 1 },
  (_, index) => IMPORTANCE_MIN + index,
);

/** 新しく足す記憶の下書き（エピソード・全体・ふつうのメモ） */
export function emptyDraft(): CardDraft {
  return { body: '', class: 'note', importance: DEFAULT_IMPORTANCE, kind: 'episode', channelId: null };
}

/** いまの記憶を直すための下書き */
export function draftOf(card: MemoryCard): CardDraft {
  return {
    body: card.body,
    class: card.class,
    importance: card.importance,
    kind: card.kind === 'core' ? 'core' : 'episode',
    channelId: card.channelId,
  };
}

/** 改行・タブなどの制御文字と、行・段落の区切り（Rust の char::is_control と U+2028・U+2029） */
const FORBIDDEN = /[\p{Cc}\u2028\u2029]/u;
const FORBIDDEN_RUNS = /[\p{Cc}\u2028\u2029]+/gu;

/** 貼り付けた改行やタブを空白に直す（記憶は1行。打った Enter は送信に使う） */
export function singleLine(value: string): string {
  return value.replace(FORBIDDEN_RUNS, ' ');
}

/** 本文の問題（なければ null）。前後の空白は保存のときに削るので、削った長さで数える */
export function bodyProblem(value: string): string | null {
  const body = value.trim();
  if (body === '') return t('bodyRequired');
  if (FORBIDDEN.test(body)) return t('bodyOneLine');
  if (textLength(body) > BODY_MAX) return t('bodyTooLong', { max: BODY_MAX });
  return null;
}

/** 忘れる話題の問題（なければ null） */
export function topicProblem(value: string): string | null {
  return textLength(value.trim()) < TOPIC_MIN ? t('topicTooShort', { min: TOPIC_MIN }) : null;
}

/** SQLite の lower() と同じく、ASCII の大文字だけを小文字にする */
const asciiLower = (value: string) => value.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());

/**
 * いまの手帳で、その話題に当たる記憶（確認に出す件数の目安）。
 * Rust の forget_topic と同じ見方: 本文に語を含む（ASCII の大文字・小文字は区別しない）。短すぎる語には当てない
 */
export function topicMatches(cards: readonly MemoryCard[], topic: string): MemoryCard[] {
  const word = asciiLower(topic.trim());
  if (textLength(word) < TOPIC_MIN) return [];
  return cards.filter((card) => card.kind !== 'board' && asciiLower(card.body).includes(word));
}
