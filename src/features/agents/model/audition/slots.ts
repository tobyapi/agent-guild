// 台本プレビューで、呼称（仲間の呼び方・口癖や語尾）と口調・性格の書き出しを台詞に当てはめる部品。純粋な関数。
import type { AuditionLanguage } from './types';

/** 仲間の呼び方の中で、名前の入る場所を示す印（「〜さん」「某某前辈」「○○ 님」） */
const NAME_MARK = /〜|～|~|○○|某某|…|\.{3}/u;
/** 口癖が語尾（前の言葉につなぐもの）であることを示す先頭の印（「〜なのです」「…if I may」） */
const ENDING_MARK = /^(?:〜|～|~|…|\.{2,})\s*/u;
/** 文末の句読点 */
const TRAILING_MARKS = /[。．.!！?？]+$/u;
/** 句読点や記号で終わっているか（口癖を1文として足すとき、句点を補わない） */
const ENDS_WITH_MARK = /[\p{P}\p{S}]$/u;
/** ト書きに出す口調・性格の長さ（文字数） */
const DIGEST_MAX = 28;

export type Catchphrase = { kind: 'ending' | 'phrase'; text: string } | null;

/** 仲間の呼び方（指定なしなら既定の呼び方。名前の印があれば見本の名前を入れる） */
export function peerWord(peers: string, language: AuditionLanguage): string {
  const slot = peers.trim();
  if (slot === '') return language.peerDefault.replace('{peer}', language.peer);
  return NAME_MARK.test(slot) ? slot.replace(NAME_MARK, () => language.peer) : slot;
}

/** 口癖・語尾の読み方: 先頭に「〜」などがあれば語尾、なければ1文として足す口癖 */
export function readCatchphrase(catchphrase: string): Catchphrase {
  const slot = catchphrase.trim();
  if (slot === '') return null;
  const ending = slot.replace(ENDING_MARK, '');
  if (ending !== slot) return ending === '' ? null : { kind: 'ending', text: ending };
  return { kind: 'phrase', text: slot };
}

/** 文の終わりに語尾をつなぐ（文末の句読点は語尾の後ろへ。語尾が自分の句読点を持っていればそれを使う） */
export function attachEnding(sentence: string, ending: string, language: AuditionLanguage): string {
  const marks = TRAILING_MARKS.exec(sentence)?.[0] ?? '';
  const body = sentence.slice(0, sentence.length - marks.length);
  const tail = ENDS_WITH_MARK.test(ending) ? '' : marks || language.stop;
  return `${body}${language.endingJoin}${ending}${tail}`;
}

/** 口癖を1文として足す形（句読点で終わっていなければ句点を補う） */
export function asSentence(phrase: string, language: AuditionLanguage): string {
  return ENDS_WITH_MARK.test(phrase) ? phrase : `${phrase}${language.stop}`;
}

/** 句点で終わる文を感嘆に変える（疑問などはそのまま） */
export function exclaimed(sentence: string, language: AuditionLanguage): string {
  return sentence.endsWith(language.stop) ? `${sentence.slice(0, -language.stop.length)}${language.exclaim}` : sentence;
}

/** ト書きに出す一行（最初の行を、長ければ切って … を付ける。空なら空） */
export function digest(text: string): string {
  const first = text.trim().split(/\r?\n/u)[0]?.trim() ?? '';
  const chars = Array.from(first);
  return chars.length > DIGEST_MAX ? `${chars.slice(0, DIGEST_MAX).join('')}…` : first;
}

/** 台詞の型の {名前} を埋める（埋めた値の中の {…} はもう読まない） */
export function fill(template: string, words: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/gu, (whole, key: string) => words[key] ?? whole);
}
