// 発言の一覧の扱い（docs/design.md §4: id で冪等に追加し、seq で並べる）。
import { parseMentions } from '@/shared/lib/mentions';
import { HUMAN_ID } from '@/shared/types/domain';
import type { Message } from '@/shared/types/domain';

/**
 * 発言を合わせる。send_message の戻り値と message-created の両方で同じ発言が届いてもよい。
 * いちばん多い「最新の1件が届いた」場合は並べ直さずに末尾へ足す。
 */
export function mergeMessages(current: readonly Message[], incoming: readonly Message[]): Message[] {
  const [single] = incoming;
  const last = current.at(-1);
  if (incoming.length === 1 && single && (!last || single.seq > last.seq)) return [...current, single];
  const byId = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.seq - b.seq);
}

/** 本文で人間（自分）が呼ばれているか（自分宛ての発言の行を目立たせる） */
export function mentionsHuman(message: Message, myName: string): boolean {
  if (message.authorId === HUMAN_ID || myName === '') return false;
  return parseMentions(message.content, [{ id: HUMAN_ID, name: myName }]).length > 0;
}

/** 一覧ごとに自分宛ての判定だけを覚える。履歴から外れた発言は引き留めない。 */
export function createMentionResolver(myName: string): (message: Message) => boolean {
  const cache = new WeakMap<Message, { content: string; authorId: string; result: boolean }>();
  return (message) => {
    const { content, authorId } = message;
    const cached = cache.get(message);
    if (cached && cached.content === content && cached.authorId === authorId) return cached.result;
    const result = mentionsHuman(message, myName);
    cache.set(message, { content, authorId, result });
    return result;
  };
}

/** 既存の全件が同じ参照・順序のまま増えた場合だけ。途中への挿入や同じ ID の差し替えは除く。 */
export function isAppend(previous: readonly Message[], messages: readonly Message[]): boolean {
  return previous.length > 0 && previous.length < messages.length && previous.every((item, i) => item === messages[i]);
}
