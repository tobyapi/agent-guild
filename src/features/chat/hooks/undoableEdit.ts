// 入力欄の文字を、ブラウザの取り消し（Ctrl+Z）の履歴に載る方法で書き換える。
// 値をプログラムで直接書き換えると履歴に入らず、Ctrl+Z で取り消せないうえ、それより前の古い取り消しが
// ずれた位置で当たって文字が混ざる（「@ハル @ハル later」）。execCommand('insertText') は入力欄の
// input イベントも出すので、制御された入力欄（React の onChange）からそのまま下書きへ届く。

/**
 * textarea の [start, end) を text に置き換える（text が空なら消す）。フォーカスを入力欄へ移す。
 * 置き換えたあとの値が expected になったら true。execCommand が使えない環境（jsdom など）や、
 * 値が expected にならなかったときは false（呼び出し側が今までどおり下書きを直接書き換える）
 */
export function replaceUndoable(
  textarea: HTMLTextAreaElement,
  start: number,
  end: number,
  text: string,
  expected: string,
): boolean {
  if (typeof document.execCommand !== 'function') return false;
  textarea.focus();
  textarea.setSelectionRange(start, end);
  const ok = document.execCommand(text === '' ? 'delete' : 'insertText', false, text);
  return ok && textarea.value === expected;
}
