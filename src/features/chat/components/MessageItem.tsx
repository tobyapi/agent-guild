import { memo, useMemo } from 'react';
import { RoleBadge } from '@/features/agents';
import { BackendTag } from '@/features/runtime';
import { formatDateTime, formatTime, isoTime } from '@/shared/lib/time';
import { Badge, Icon } from '@/shared/ui';
import type { Delegation, Message, RoleName } from '@/shared/types/domain';
import { useLanguage } from '@/shared/i18n';
import { jumpToMessage, messageElementId } from '../jump';
import type { HighlightPhase } from '../jump';
import type { AuthorView } from '../model/authors';
import type { TaskLink } from '../model/delegations';
import { choiceSource, readChoiceView, type ChoiceGate, type ChoiceRead } from '../model/choiceRead';
import { ChoiceBlock } from './ChoiceBlock';
import { CliUpdateBlock } from './CliUpdateBlock';
import { MessageAttachments } from './MessageAttachments';
import { MessageAvatar } from './MessageAvatar';
import { MessageBody } from './MessageBody';
import { MessageReactions } from './MessageReactions';
import { TaskCard } from './TaskCard';
import { t } from '../i18n';
import { SkillUsageLabels } from './SkillUsageLabels';
import styles from './Message.module.css';

const TASK_LINK_KEYS = { result: 'taskLinkResult', summary: 'taskLinkSummary' } as const;

export interface MessageItemProps {
  message: Message;
  timeZone?: string;
  author: AuthorView;
  /** このチャンネルでの発言者の今の役割（見出しの札）。人間・削除済み・不明・役割なしは null */
  role: RoleName | null;
  /** まとまりの先頭（アバターと見出しを出す） */
  head: boolean;
  /** ライブで届いた発言（登場の動きをつける） */
  live: boolean;
  /** 自分が呼ばれている（行を目立たせる） */
  mentionsMe: boolean;
  renderBody: (content: string) => string;
  /** この発言（tasks ブロック）から作られた割り振り。delegationId があってまだ読めていなければ undefined */
  delegation: Delegation | undefined;
  /** 割り振りの結果・まとめの発言なら、カードへ戻る導線（見出しの札） */
  taskLink: TaskLink | undefined;
  /** 「結果を見る」などで移ってきた発言の光らせ方 */
  highlight: HighlightPhase | undefined;
  /** a2ui ブロックの選択肢を押せるか（ボタンにできる発言だけが使う） */
  choiceGate: ChoiceGate;
  /** 回答済みの提案なら選んだ番号（一致しなければ null）。未回答なら undefined */
  choiceAnswer?: number | null;
  /** リアクションを付けた人の表示（発言者と同じ引き方。参照は変えないこと） */
  resolveAuthor: (authorId: string) => AuthorView;
}

/**
 * 1件の発言。先頭ならアバター（本文の :emote の気分に合う表情）と見出し、続きなら左の列に時刻（ホバーで見える）。
 * 足元にリアクションの札、右上にリアクションを付けるバー
 */
export const MessageItem = memo(function MessageItem(props: MessageItemProps) {
  // memo で親の描き直しを飛ばすので、言語が変わったら自分で描き直す
  useLanguage();
  const { message, author, role, head, live, mentionsMe, highlight, taskLink, timeZone, resolveAuthor } = props;
  return (
    <article
      id={messageElementId(message.id)}
      className={styles.message}
      data-human={author.human ? '' : undefined}
      data-head={head ? '' : undefined}
      data-live={live ? '' : undefined}
      data-self={mentionsMe ? '' : undefined}
      data-deleted={author.deleted ? '' : undefined}
      data-highlight={highlight}
    >
      {head ? (
        <MessageAvatar message={message} author={author} className={styles.avatar} />
      ) : (
        <time
          className={styles.gutter}
          dateTime={isoTime(message.createdAt)}
          title={formatDateTime(message.createdAt, timeZone)}
        >
          {formatTime(message.createdAt, timeZone)}
        </time>
      )}
      {head && <MessageHeader message={message} author={author} role={role} taskLink={taskLink} timeZone={timeZone} />}
      <MessageContent {...props} />
      <MessageReactions messageId={message.id} reactions={message.reactions} resolveAuthor={resolveAuthor} />
    </article>
  );
});

/** 見出しの下: 本文（エラー発言は理由）と、選択肢（a2ui ブロックの代わり）と、割り振りのカード（tasks ブロックの代わり） */
function MessageContent({ message, author, renderBody, delegation, choiceGate, choiceAnswer }: MessageItemProps) {
  const eligible = !author.human && ['chat', 'autonomous', 'progress'].includes(message.kind);
  const { content, read } = useMemo(() => readChoiceView(message, choiceSource(message)), [message]);
  return (
    <>
      {message.kind === 'error' && <ErrorBody content={message.content} />}
      {message.kind !== 'error' && content !== '' && (
        <MessageBody content={content} render={renderBody} agentId={author.human ? null : message.authorId} />
      )}
      {read && <ReadBlock read={read} message={message} gate={choiceGate} answer={choiceAnswer} />}
      <MessageAttachments message={message} />
      {eligible && <SkillUsageLabels usage={message.skillUsage} messageId={message.id} />}
      {message.delegationId !== null &&
        (delegation ? <TaskCard delegation={delegation} /> : <p className={styles.taskLoading}>{t('taskLoading')}</p>)}
    </>
  );
}

interface ReadBlockProps {
  read: ChoiceRead;
  message: Message;
  gate: ChoiceGate;
  answer: number | null | undefined;
}

/** a2ui ブロックの代わりに出すもの: 選択肢か、CLI の更新ボタン */
function ReadBlock({ read, message, gate, answer }: ReadBlockProps) {
  const target = { gate, channelId: message.channelId, messageId: message.id };
  if (read.kind === 'update') return <CliUpdateBlock signal={read.signal} {...target} />;
  return <ChoiceBlock read={read} answer={answer} authorId={message.authorId} {...target} />;
}

function MessageHeader({
  message,
  author,
  role,
  taskLink,
  timeZone,
}: {
  message: Message;
  author: AuthorView;
  role: RoleName | null;
  taskLink: TaskLink | undefined;
  timeZone?: string;
}) {
  return (
    <header className={styles.header}>
      <span className={styles.name}>{author.name}</span>
      {author.deleted && <span className={styles.deletedNote}>{t('deletedNote')}</span>}
      <RoleBadge role={role} />
      {author.backend && <BackendTag backendId={author.backend} showStatus={false} />}
      {message.kind === 'autonomous' && <Badge tone="autonomous">💡 {t('autonomous')}</Badge>}
      {message.kind === 'progress' && (
        <Badge tone="outline" title={t('progressTitle')}>
          {t('progressBadge')}
        </Badge>
      )}
      {taskLink && (
        <button type="button" className={styles.taskLink} onClick={() => jumpToMessage(taskLink.planMessageId)}>
          {taskLink.kind === 'result' && <Icon name="return" />}
          {t(TASK_LINK_KEYS[taskLink.kind])}
        </button>
      )}
      <time
        className={styles.time}
        dateTime={isoTime(message.createdAt)}
        title={formatDateTime(message.createdAt, timeZone)}
      >
        {formatTime(message.createdAt, timeZone)}
      </time>
    </header>
  );
}

/** エラー発言: 本文の代わりに「返答できませんでした」と理由 */
function ErrorBody({ content }: { content: string }) {
  return (
    <div className={styles.error}>
      <b className={styles.errorTitle}>
        <Icon name="alert" />
        {t('errorTitle')}
      </b>
      <span className={styles.errorText}>{content}</span>
    </div>
  );
}
