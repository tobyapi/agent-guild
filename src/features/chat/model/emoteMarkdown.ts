// 気持ちの装飾 :emote[語句]{mood=…} を本文の HTML にする marked の拡張（読み取りの正は @/shared/lib/emote の matchEmote）。
// - 気分が分かれば <span class="emote" data-emote-mood="joy">語句</span>。色と動きは CSS（MarkdownEmote.module.css）が決める
// - 知らない気分・壊れた指定・閉じ忘れは、記号を出さず語句だけをふつうの文字にする（続きの文章は消さない）
// - コードの中は marked が先に読むので、ここへは届かない
import type { TokenizerAndRendererExtension, Tokens } from 'marked';
import { matchEmote } from '@/shared/lib/emote';
import type { EmoteMatch } from '@/shared/lib/emote';
import { escapeHtml } from '@/shared/lib/html';

const OPENING = ':emote[';
/** 語句のあとの `{…}`（閉じ忘れも含む）の範囲は、正の読み取りに短い語句を渡して決める */
const PROBE = ':emote[x]';

interface EmoteToken extends Tokens.Generic {
  type: 'emote';
  html: string;
}

/** 先頭の角括弧と対になる閉じ括弧の次の位置。同じ行に対がなければ null */
function balancedEnd(source: string): number | null {
  let depth = 0;
  for (let at = OPENING.length - 1; at < source.length; at++) {
    const char = source[at];
    if (char === '\n' || char === '\r') return null;
    if (char === '[') depth += 1;
    if (char === ']' && --depth === 0) return at + 1;
  }
  return null;
}

/** 語句だけを残す読み方（気分は付けない）。end は語句（閉じていれば閉じ括弧まで）の終わり */
function plainEmote(source: string, end: number, closed: boolean): EmoteMatch {
  const tail = closed ? (matchEmote(PROBE + source.slice(end))?.raw.length ?? PROBE.length) - PROBE.length : 0;
  return { raw: source.slice(0, end + tail), text: source.slice(OPENING.length, closed ? end - 1 : end), mood: null };
}

/** 語句が角括弧を含んでいて、正の読み取りが最初の閉じ括弧で語句を切った形か（`{…}` は読めていない） */
function cutAtInnerBracket(match: EmoteMatch): boolean {
  return match.text.includes('[') && match.raw === `${OPENING}${match.text}]`;
}

/**
 * source の先頭の :emote を読む。正の読み取りが対象外にする形（空の語句・長すぎる語句・語句の中の角括弧）でも
 * 記号を残さないよう、語句だけを残す読み方で補う
 */
export function readEmote(source: string): EmoteMatch | null {
  if (!source.startsWith(OPENING)) return null;
  const strict = matchEmote(source);
  if (strict && !cutAtInnerBracket(strict)) return strict;
  const end = balancedEnd(source);
  if (end !== null) return plainEmote(source, end, true);
  return strict ?? plainEmote(source, /^[^\r\n]*/.exec(source)?.[0].length ?? source.length, false);
}

/** 表示する HTML。語句は必ずエスケープする */
export function emoteHtml({ text, mood }: Pick<EmoteMatch, 'text' | 'mood'>): string {
  const phrase = escapeHtml(text);
  return mood === null ? phrase : `<span class="emote" data-emote-mood="${mood}">${phrase}</span>`;
}

export const emoteInline: TokenizerAndRendererExtension = {
  name: 'emote',
  level: 'inline',
  start: (source) => source.indexOf(OPENING),
  tokenizer(source) {
    const match = readEmote(source);
    if (!match) return undefined;
    const token: EmoteToken = { type: 'emote', raw: match.raw, html: emoteHtml(match) };
    return token;
  },
  renderer: (token) => (token as EmoteToken).html,
};
