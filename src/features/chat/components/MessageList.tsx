import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useProfile } from '@/features/profile';
import { Icon } from '@/shared/ui';
import type { Channel, Message } from '@/shared/types/domain';
import { useAuthorResolver, useKnownNames } from '../hooks/useAuthorResolver';
import { useChannelDelegations } from '../hooks/useChannelDelegations';
import { useChannelLog } from '../hooks/useChannelLog';
import { useMessageRenderer } from '../hooks/useMessageRenderer';
import { useMessageScroll } from '../hooks/useMessageScroll';
import { isWindowBlur } from '../hooks/windowBlur';
import { useToday } from '../hooks/useToday';
import { useQueuedJump } from '../jump';
import { useChoiceViews } from '../hooks/useChoiceViews';
import { createMentionResolver } from '../model/messages';
import { buildTimeline, type TimelineItem } from '../model/timeline';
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

type Row = Exclude<TimelineItem, { type: 'group' }> | { type: 'head' | 'tail'; key: string; message: Message };

// まとまりを判定してから1行ずつにする。表示範囲の先頭でも、続きの発言に見出しを付けない。
function toRows(items: TimelineItem[]) {
  const rows: Row[] = [];
  for (const item of items) {
    if (item.type !== 'group') rows.push(item);
    else item.messages.forEach((message, i) => rows.push({ type: i ? 'tail' : 'head', key: message.id, message }));
  }
  return rows;
}

function visibleRows(rows: Row[], { start, end } = { start: 0, end: rows.length }, pins: (string | undefined)[]) {
  // 最初の日付も測って、初回に遡る前から区切りの高さを反映する。
  const indices = new Set<number>();
  if (rows[0]?.type === 'day') indices.add(0);
  for (let i = start; i < end; i++) indices.add(i);
  for (const key of pins) {
    if (key === undefined) continue;
    const index = rows.findIndex((r) => r.key === key);
    if (index >= 0) indices.add(index);
  }
  return [...indices].sort((a, b) => a - b);
}

/** メッセージ一覧（日付の区切り・システム発言・同じ人の連続投稿のまとまり） */
export function MessageList({ channel, backdrop }: { channel: Channel; backdrop?: ReactNode }) {
  return <ChannelList key={channel.id} channel={channel} backdrop={backdrop} />;
}

function ChannelList({ channel, backdrop }: { channel: Channel; backdrop?: ReactNode }) {
  const log = useChannelLog(channel.id);
  // 初回取得の履歴に加え、別のチャンネルを見ている間に届いていた発言も新着から除く。
  const [lastSeqOnEntry] = useState(() => log.messages.at(-1)?.seq ?? 0);
  const liveAfterSeq = Math.max(log.liveAfterSeq, lastSeqOnEntry);
  const [seen] = useState(() => new Set<string>());
  const [focus, setFocus] = useState<string>();
  const delegations = useChannelDelegations(channel.id);
  const rows = useMemo(
    () => toRows(buildTimeline(log.messages, (message) => delegations.links.has(message.id))),
    [log.messages, delegations.links],
  );
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const scroll = useMessageScroll({
    scrollerRef,
    contentRef,
    rows,
    messages: log.messages,
    canLoadOlder: log.hasMore && !log.loadingOlder,
    onLoadOlder: log.requestOlder,
  });
  const { target, highlight } = useQueuedJump(channel.id, scrollerRef);
  // 遡り中も新着・移動先・操作中の行はログ内の本来の位置に残す。
  const indices = visibleRows(rows, scroll.range, [target, focus, scroll.showJump ? rows.at(-1)?.key : undefined]);
  const renderRow = useRenderRow(channel, log, delegations, highlight);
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
          {indices.map((index) => {
            const row = rows[index]!;
            return (
              <WindowRow
                key={row.key}
                index={index}
                row={row}
                seen={seen}
                liveAfterSeq={liveAfterSeq}
                setFocus={setFocus}
                renderRow={renderRow}
              />
            );
          })}
          <div aria-hidden="true" />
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

interface WindowRowProps {
  index: number;
  row: Row;
  seen: Set<string>;
  liveAfterSeq: number;
  setFocus: (key: string | undefined) => void;
  renderRow: ReturnType<typeof useRenderRow>;
}

function WindowRow({ index, row, seen, liveAfterSeq, setFocus, renderRow }: WindowRowProps) {
  // 表示中の再描画でフェードを止めない。実際に取り付けた新着の ID だけを、このチャンネルの間覚える。
  const [first] = useState(() => !seen.has(row.key));
  const live = first && row.type !== 'day' && row.message.seq > liveAfterSeq;
  useLayoutEffect(() => {
    if (live) seen.add(row.key);
  }, [live, row.key, seen]);
  return (
    <div
      className={styles.row}
      data-row={index}
      aria-live={live ? undefined : 'off'}
      onFocusCapture={() => setFocus(row.key)}
      onBlurCapture={(event) => {
        if (!isWindowBlur(event.nativeEvent)) setFocus(undefined);
      }}
    >
      {renderRow(row, live)}
    </div>
  );
}

function useRenderRow(
  channel: Channel,
  log: ReturnType<typeof useChannelLog>,
  delegations: ReturnType<typeof useChannelDelegations>,
  highlight: ReturnType<typeof useQueuedJump>['highlight'],
) {
  const today = useToday();
  const renderBody = useMessageRenderer();
  const resolveAuthor = useAuthorResolver();
  const choiceFor = useChoiceViews(log.messages, resolveAuthor, channel);
  const names = useKnownNames();
  const mentionsMe = useMentionsMe(channel.memberIds, resolveAuthor);
  return function renderRow(item: Row, live: boolean) {
    if (item.type === 'day') return <DaySeparator at={item.at} today={today} />;
    if (item.type === 'system') return <SystemNotice message={item.message} names={names} />;
    const { message } = item;
    const author = resolveAuthor(message.authorId);
    return (
      <MessageItem
        message={message}
        author={author}
        head={item.type === 'head'}
        live={live}
        mentionsMe={mentionsMe(message)}
        renderBody={renderBody}
        delegation={message.delegationId === null ? undefined : delegations.byId[message.delegationId]}
        taskLink={delegations.links.get(message.id)}
        highlight={highlight?.messageId === message.id ? highlight.phase : undefined}
        {...choiceFor(message, author)}
      />
    );
  };
}
