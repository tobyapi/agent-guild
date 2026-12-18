// 人間のリアクションを送る（付ける・付け替える・外す）。振り分けは起こさない（エージェントは動かない）。
import { reportError } from '@/shared/ui';
import { chatApi } from './api';
import { receiveMessageUpdate } from './store';

/**
 * emoji が null なら外す。別の絵文字を送れば付け替わる（1 つの発言に 1 つ）。
 * コマンドが返した発言ですぐに一覧を直す（同じ内容が message-updated でも届く）。失敗はトーストで知らせる
 */
export async function reactToMessage(messageId: string, emoji: string | null): Promise<void> {
  try {
    receiveMessageUpdate(await chatApi.react(messageId, emoji));
  } catch (error) {
    reportError(error);
  }
}
