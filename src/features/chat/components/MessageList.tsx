import { useMemo, useRef, type ReactNode } from 'react';
import { useProfile } from '@/features/profile';
import { Icon } from '@/shared/ui';
import type { Channel } from '@/shared/types/domain';
import { useAuthorResolver, useKnownNames } from '../hooks/useAuthorResolver';
import { useChannelDelegations } from '../hooks/useChannelDelegations';
import { useChannelLog } from '../hooks/useChannelLog';
import { useMessageRenderer } from '../hooks/useMessageRenderer';
import { useMessageScroll } from '../hooks/useMessageScroll';
import { useToday } from '../hooks/useToday';
import { useJumpStore, useQueuedJump } from '../jump';
import { useChoiceViews } from '../hooks/useChoiceViews';
import { createMentionResolver } from '../model/messages';
import { buildTimeline } from '../model/timeline';
import { MessageItem } from './MessageItem';
import { DaySeparator, LogStart, SystemNotice } from './TimelineParts';
import { t } from '../i18n';
import styles from './MessageList.module.css';

function useMentionsMe(memberIds: readonly string[], resolveAuthor: ReturnType<typeof useAuthorResolver>) {
  const me = useProfile();
  // 同内容のスナップショットでも配列は新しくなる。画像を含めず、参加者の ID・名前・削除状態を比べる。
  const members = useMemo(() => {
    const entries = memberIds.map((id) => {
      const { name, deleted } = resolveAuthor(id);
      return [id, name, deleted];
    });
    return JSON.stringify(entries);
  }, [memberIds, resolveAuthor]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 参加者の変更時にも判定を作り直す
  return useMemo(() => createMentionResolver(me.name), [me.name, members]);
}

/** メッセージ一覧（日付の区切り・システム発言・同じ人の連続投稿のまとまり） */
export function MessageList({ channel, backdrop }: { channel: Channel; backdrop?: ReactNode }) {
  const log = useChannelLog(channel.id);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const scroll = useMessageScroll({
    scrollerRef,
    contentRef,
    channelId: channel.id,
    messages: log.messages,
    canLoadOlder: log.hasMore && !log.loadingOlder,
    onLoadOlder: log.requestOlder,
  });
  const delegations = useChannelDelegations(channel.id);
  // 結果・まとめの発言は見出しに札を出すので、必ず新しいまとまりを始める
  const items = useMemo(
    () => buildTimeline(log.messages, (message) => delegations.links.has(message.id)),
    [log.messages, delegations.links],
  );
  const today = useToday();
  const renderBody = useMessageRenderer();
  const resolveAuthor = useAuthorResolver();
  const choiceFor = useChoiceViews(log.messages, resolveAuthor, channel);
  const names = useKnownNames();
  const mentionsMe = useMentionsMe(channel.memberIds, resolveAuthor);
  const highlight = useJumpStore((state) => state.highlight);
  useQueuedJump(channel.id);

  return (
    <div className={styles.frame}>
      {backdrop}
      <div ref={scrollerRef} className={styles.scroller} onScroll={scroll.onScroll}>
        <div
          ref={contentRef}
          className={styles.content}
          role="log"
          aria-label={t('logLabel', { channel: channel.name })}
        >
          <LogStart
            channel={channel}
            ready={log.ready}
            hasMore={log.hasMore}
            loadingOlder={log.loadingOlder}
            onLoadOlder={scroll.requestOlder}
          />
          {items.map((item) => {
            if (item.type === 'day') return <DaySeparator key={item.key} at={item.at} today={today} />;
            if (item.type === 'system') return <SystemNotice key={item.key} message={item.message} names={names} />;
            const author = resolveAuthor(item.authorId);
            return item.messages.map((message, index) => (
              <MessageItem
                key={message.id}
                message={message}
                author={author}
                head={index === 0}
                live={message.seq > log.liveAfterSeq}
                mentionsMe={mentionsMe(message)}
                renderBody={renderBody}
                delegation={message.delegationId === null ? undefined : delegations.byId[message.delegationId]}
                taskLink={delegations.links.get(message.id)}
                highlight={highlight?.messageId === message.id ? highlight.phase : undefined}
                {...choiceFor(message, author)}
              />
            ));
          })}
        </div>
      </div>
      {scroll.showJump && (
        <button type="button" className={styles.jump} onClick={scroll.jumpToBottom}>
          {t('newMessages')}
          <Icon name="arrowDown" />
        </button>
      )}
    </div>
  );
}
