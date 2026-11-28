import { useEffect } from 'react';
import type { RefObject } from 'react';
import { onMentionRequest } from '../composerRequests';
import { composerDrafts } from '../draftStore';
import { draftWithMention } from '../model/mentionDraft';

/**
 * 「そのほか」ボタンからの要求を受けて、下書きに「@名前 」を用意し、入力欄にフォーカスする。
 * 下書きが変わったときだけキャレット（末尾）を pendingCaretRef に置く。変わらないのに置くと、
 * useComposer の layout effect（text が変わったときだけ動く）に残って、次の1文字でキャレットが跳ぶ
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
        const next = draftWithMention(composerDrafts.text(channelId), request.author, request.everyone);
        if (next !== null) {
          pendingCaretRef.current = next.length;
          composerDrafts.setText(channelId, next);
        }
        textarea?.focus();
      }),
    [channelId, textareaRef, pendingCaretRef],
  );
}
