// 気持ちの装飾 :emote[語句]{mood=…} の読み取りと、気分・動作に合う表情（docs/reply-blocks.md）。
// 色と動きは画面が決める。指定が壊れていても記号は出さず、語句だけをふつうの文字で見せる。
import type { ExpressionSlot } from '@/shared/types/domain';

export const EMOTE_MOODS = ['whisper', 'joy', 'hesitate', 'sigh', 'eureka', 'serious'] as const;
export type EmoteMood = (typeof EMOTE_MOODS)[number];

export interface EmoteMatch {
  /** 本文のうち、この装飾が占める部分 */
  raw: string;
  /** 囲まれた語句 */
  text: string;
  /** 知らない気分・壊れた指定なら null（語句だけをふつうの文字で出す） */
  mood: EmoteMood | null;
}

const HEAD = /^:emote\[([^\]\r\n]{1,120})\]/;
const OPTIONS = /^\{([^}\r\n]{0,80})\}/;
/** 閉じ忘れた指定（`{mood=joy` で終わる）。続きの文章は消さない */
const OPEN_OPTIONS = /^\{\s*(?:mood\s*=\s*"?[a-z]*"?)?/;
const MOOD = /^\s*mood\s*=\s*(?:"([a-z]+)"|([a-z]+))\s*$/;
/** 閉じ括弧のない書きかけ（行末まで） */
const UNCLOSED = /^:emote\[([^\]\r\n]{0,120})(?=\r?\n|$)/;

/** `{…}` の中身から気分を読む（知らない気分・余計な指定は null） */
function moodOf(options: string): EmoteMood | null {
  const named = MOOD.exec(options);
  const name = named?.[1] ?? named?.[2];
  return EMOTE_MOODS.find((mood) => mood === name) ?? null;
}

function unclosedEmote(source: string): EmoteMatch | null {
  const unclosed = UNCLOSED.exec(source);
  return unclosed ? { raw: unclosed[0], text: unclosed[1] ?? '', mood: null } : null;
}

/** source の先頭が :emote なら、その範囲・語句・気分を返す。先頭が :emote でなければ null */
export function matchEmote(source: string): EmoteMatch | null {
  const head = HEAD.exec(source);
  if (!head) return unclosedEmote(source);
  const rest = source.slice(head[0].length);
  const options = OPTIONS.exec(rest);
  const tail = options ? options[0] : (OPEN_OPTIONS.exec(rest)?.[0] ?? '');
  return { raw: head[0] + tail, text: head[1] ?? '', mood: options ? moodOf(options[1] ?? '') : null };
}

const CODE = /```[\s\S]*?(?:```|$)|`[^`\r\n]*`/g;

/** 本文の最初の（気分の分かる）:emote の気分。コードの中は見ない。なければ null */
export function firstEmoteMood(content: string): EmoteMood | null {
  if (!content.includes(':emote[')) return null;
  const text = content.replace(CODE, ' ');
  for (let at = text.indexOf(':emote['); at >= 0; at = text.indexOf(':emote[', at + 1)) {
    const mood = matchEmote(text.slice(at))?.mood;
    if (mood) return mood;
  }
  return null;
}

/** 気分に合う表情（ささやきは通常の顔のまま） */
export const MOOD_EXPRESSION: Readonly<Record<EmoteMood, ExpressionSlot | null>> = {
  whisper: null,
  joy: 'joy',
  hesitate: 'confused',
  sigh: 'confused',
  eureka: 'eureka',
  serious: 'focus',
};

/** 動作中の段階: 考えている（「考え中…」）か、道具で作業している（「Web検索: …」のように見出しがある）か */
export type ActivityPhase = 'thinking' | 'working';

export function activityPhase(detail: string): ActivityPhase {
  return /^[^:：]+[:：]/.test(detail.trim()) ? 'working' : 'thinking';
}

/** 動作中の顔: 考えているあいだは思案、作業しているあいだは集中 */
export const PHASE_EXPRESSION: Readonly<Record<ActivityPhase, ExpressionSlot>> = {
  thinking: 'thinking',
  working: 'focus',
};

/** 表情の絵がないときに、通常の顔へ重ねる印（絵文字） */
export const EXPRESSION_BADGE: Readonly<Record<ExpressionSlot, string>> = {
  thinking: '💭',
  joy: '✨',
  focus: '🔥',
  confused: '💦',
  eureka: '💡',
};
