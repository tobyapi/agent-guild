// 気持ちの装飾（:emote）の HTML を無害化のあとに確かめる。
// 残すのは <span class="emote" data-emote-mood="…">（気分は6つのどれか）の組だけ。それ以外の要素からは印を外し、
// ふつうの文字として出す（色や動きを、本文の作り手が自由に付けられないようにする）。
import DOMPurify from 'dompurify';
import { EMOTE_MOODS } from '@/shared/lib/emote';

const CLASS = 'emote';
const MOOD = 'data-emote-mood';

function isMood(value: string | null): boolean {
  return EMOTE_MOODS.some((mood) => mood === value);
}

/** 正しい組なら、クラスを emote だけにそろえ、ほかの属性を外す。違えば印（クラスと気分）を外す */
export function sanitizeEmote(node: Element): void {
  const marked = node.classList.contains(CLASS);
  if (!marked && !node.hasAttribute(MOOD)) return;
  if (marked && node.tagName.toLowerCase() === 'span' && isMood(node.getAttribute(MOOD))) {
    for (const name of node.getAttributeNames()) {
      if (name !== MOOD) node.removeAttribute(name);
    }
    node.setAttribute('class', CLASS);
    return;
  }
  node.removeAttribute(MOOD);
  node.classList.remove(CLASS);
  if (node.classList.length === 0) node.removeAttribute('class');
}

/** DOMPurify が属性を除去した後に、:emote の印を確かめる（文字の装飾の検証と同じ場所で動く） */
export function installEmoteSanitizer(): void {
  DOMPurify.addHook('afterSanitizeAttributes', (node) => {
    if (node.nodeType === 1) sanitizeEmote(node);
  });
}
