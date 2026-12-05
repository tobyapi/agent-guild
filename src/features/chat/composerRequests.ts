// 一覧から入力欄への受け渡し（「そのほか」ボタン → 入力欄に「@名前 」）。
// 一覧と入力欄はいつも同じチャンネルで一緒に描かれる（ChatView）ので、要求は残さずその場で受け手を呼ぶ。
// 受け手がいなければ何もしない（あとで別の場面の下書きを書き換えたり、フォーカスを奪ったりしない）。
import type { MentionTarget } from '@/shared/lib/mentions';

export interface MentionRequest {
  /** 呼びかける相手（提案した AI。名前は押した時点の記録から取る） */
  author: MentionTarget;
  /** 削除されていない全エージェント（下書きがすでに相手を呼んでいるかの判定に使う） */
  everyone: readonly MentionTarget[];
  /** 一覧から答えるときに下書きへ添える、元の質問の引用行 */
  quote?: string;
}

type Receiver = (request: MentionRequest) => void;

const receivers = new Map<string, Receiver>();

/** チャンネルの入力欄を受け手として登録する。戻り値で解除（自分の関数が登録されているときだけ消す） */
export function onMentionRequest(channelId: string, receiver: Receiver): () => void {
  receivers.set(channelId, receiver);
  return () => {
    if (receivers.get(channelId) === receiver) receivers.delete(channelId);
  };
}

/** そのチャンネルの入力欄へ届ける。受け手がいなければ何もせず false */
export function requestMention(channelId: string, request: MentionRequest): boolean {
  const receiver = receivers.get(channelId);
  if (!receiver) return false;
  receiver(request);
  return true;
}
