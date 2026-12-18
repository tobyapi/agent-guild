// MessageReactions のテスト用: 札の持ち主の表示・ストアの発言・react_to_message の代わり（MessageReactions*.test.tsx で共有）。
import { vi } from 'vitest';
import { HUMAN_ID } from '@/shared/types/domain';
import type { Reaction } from '@/shared/types/domain';
import { chatApi } from '../api';
import type { AuthorView } from '../model/authors';
import { message } from '../model/choiceFixtures.test-support';
import { useChatStore } from '../store';
import { MessageReactions } from './MessageReactions';

const view = (name: string, extra: Partial<AuthorView> = {}): AuthorView => ({
  name,
  avatar: '',
  color: '',
  frame: '',
  tag: null,
  backend: null,
  human: false,
  deleted: false,
  ...extra,
});

const ACTORS: Record<string, AuthorView> = {
  [HUMAN_ID]: view('ソラ', { avatar: '🌸', human: true }),
  'agent-a': view('ハル', { avatar: '🦊' }),
  'agent-gone': view('ギア', { deleted: true }),
};

/** 発言者と同じ引き方（知らない ID は「不明なメンバー」の削除済み） */
export const resolveActor = (id: string): AuthorView =>
  ACTORS[id] ?? view('（不明なメンバー）', { avatar: '?', deleted: true });

/** チャンネル c に、リアクションの付いた発言 m1 を1件だけ置く */
export function seedMessage(reactions?: Reaction[]): void {
  const target = message({ id: 'm1', content: '完了しました', reactions });
  useChatStore.setState({
    logs: { c: { messages: [target], status: 'ready', hasMore: false, loadingOlder: false, liveAfterSeq: 0 } },
  });
}

/** ストアの発言を読んで描く（コマンドの戻り値で、一覧がすぐに直ることを確かめる） */
export function StoredReactions() {
  const target = useChatStore((state) => state.logs.c?.messages[0]);
  if (!target) return null;
  return (
    <article>
      <MessageReactions messageId={target.id} reactions={target.reactions} resolveAuthor={resolveActor} />
    </article>
  );
}

/** react_to_message の代わり: 人間の分を外してから付け直す（null なら外すだけ）。最新の発言を返す */
export function answerLikeBackend() {
  return vi.spyOn(chatApi, 'react').mockImplementation((messageId, emoji) => {
    const current = useChatStore.getState().logs.c!.messages.find((item) => item.id === messageId)!;
    const others = (current.reactions ?? []).filter((item) => item.actorId !== HUMAN_ID);
    const reactions = emoji === null ? others : [...others, { actorId: HUMAN_ID, emoji, note: null }];
    return Promise.resolve({ ...current, reactions: reactions.length > 0 ? reactions : undefined });
  });
}
