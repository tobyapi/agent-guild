import type { ReactNode } from 'react';
import { useExpressiveness } from '@/features/runtime';
import type { Channel } from '@/shared/types/domain';
import { ActivityBar } from './ActivityBar';
import { Composer } from './Composer';
import { OperationApprovals } from './OperationApprovals';
import { MessageList } from './MessageList';
import styles from './ChatView.module.css';

/**
 * 中央の会話: メッセージ一覧・動作中表示・入力欄。
 * 全体設定「表現の豊かさ」を data-expressiveness で CSS へ渡す（:emote の色と動きの強さ。静寂なら装飾なし）
 */
export function ChatView({ channel, timelineBackdrop }: { channel: Channel; timelineBackdrop?: ReactNode }) {
  const expressiveness = useExpressiveness();
  return (
    <div className={styles.chat} data-expressiveness={expressiveness}>
      <MessageList channel={channel} backdrop={timelineBackdrop} />
      <OperationApprovals channelId={channel.id} />
      <ActivityBar channelId={channel.id} />
      <Composer key={channel.id} channel={channel} />
    </div>
  );
}
