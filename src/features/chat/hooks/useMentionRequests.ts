import { useEffect } from 'react';
import type { RefObject } from 'react';
import { onMentionRequest } from '../composerRequests';
import { composerDrafts } from '../draftStore';
import { draftWithMention } from '../model/mentionDraft';
import { replaceUndoable } from './undoableEdit';

/**
 * 「そのほか」ボタンからの要求を受けて、下書きに「@名前 」を用意し、入力欄にフォーカスする。
 * 下書きが変わったときだけキャレット（末尾）を pendingCaretRef に置く。変わらないのに置くと、
 * useComposer の layout effect（text が変わったときだけ動く）に残って、次の1文字でキャレットが跳ぶ。
 * 「@名前 」は取り消しの履歴に載る方法で入れる（押した直後の Ctrl+Z 1回で「@名前 」だけが消える）
 */
export function useMentionRequests(
  channelId: string,
  textareaRef: RefObject<HTMLTextAreaElement | null>,
  pendingCaretRef: RefObject<number | null>,
) {
  useEffect(
    () =>
      onMentionRequest(channelId, (request) => {
        const textarea = textareaRef.current;
        // IME で確定したばかりの値が下書きにまだ届いていないことがあるので、先にそろえる（定型文の差し込みと同じ）
        if (textarea && textarea.value !== composerDrafts.text(channelId)) {
          composerDrafts.setText(channelId, textarea.value);
        }
        const current = composerDrafts.text(channelId);
        const next = draftWithMention(current, request.author, request.everyone, request.quote);
        if (next !== null && !(textarea && typeMention(textarea, current, next))) {
          pendingCaretRef.current = next.length;
          composerDrafts.setText(channelId, next);
        }
        textarea?.focus();
      }),
    [channelId, textareaRef, pendingCaretRef],
  );
}

/**
 * 下書き current を next にする。next が current で終わるなら先頭に足した分だけを、そうでなければ（空白だけの
 * 下書きを置き換えるとき）全体を入れ替える。入れたらキャレットは末尾（直接書き換えるときと同じ位置）
 */
function typeMention(textarea: HTMLTextAreaElement, current: string, next: string): boolean {
  const kept = next.endsWith(current) ? current.length : 0;
  const added = next.slice(0, next.length - kept);
  if (!replaceUndoable(textarea, 0, current.length - kept, added, next)) return false;
  textarea.setSelectionRange(next.length, next.length);
  return true;
}
