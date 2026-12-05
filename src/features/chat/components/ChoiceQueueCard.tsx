import { channelMark } from '@/shared/lib/channelIcon';
import { errorMessage } from '@/shared/lib/errors';
import { formatDateTime, isoTime } from '@/shared/lib/time';
import type { Channel } from '@/shared/types/domain';
import { Button, Icon, notifyError } from '@/shared/ui';
import { closeQueuedQuestion, type QueuedQuestion } from '../choiceQueueStore';
import { useChoiceSending, useChoiceStore } from '../choiceStore';
import { t } from '../i18n';
import type { AuthorView } from '../model/authors';
import { ChoiceBlock } from './ChoiceBlock';
import styles from './ChoiceQueue.module.css';

export interface QueueItem {
  channel: Channel;
  question: QueuedQuestion;
  answer: number | null | undefined;
  author: AuthorView;
}

export function ChoiceQueueCard({
  channel,
  question,
  answer,
  author,
  onNavigate,
}: QueueItem & {
  onNavigate: (question: QueuedQuestion, other: boolean) => void;
}) {
  const sending = useChoiceSending(channel.id);
  const dismiss = () => {
    try {
      if (useChoiceStore.getState().sending[channel.id]) return;
      closeQueuedQuestion(question.messageId);
    } catch (error) {
      notifyError(t('queueCloseFailed', { reason: errorMessage(error) }));
    }
  };
  return (
    <li className={styles.card}>
      <article>
        <div className={styles.meta}>
          <bdi className={styles.channel}>
            {channelMark(channel)} {channel.name}
          </bdi>
          <bdi>{author.name}</bdi>
          <time dateTime={isoTime(question.createdAt)}>{formatDateTime(question.createdAt)}</time>
        </div>
        <h3 className={styles.question}>{question.summary || t('queueQuestion')}</h3>
        {answer === undefined ? (
          <ChoiceBlock
            read={{ kind: 'buttons', labels: question.labels }}
            gate="open"
            channelId={channel.id}
            messageId={question.messageId}
            authorId={question.authorId}
            queueOther={() => onNavigate(question, true)}
          />
        ) : (
          <p className={styles.answer}>
            <Icon name="check" /> {answer === null ? t('choiceAnswered') : question.labels[answer]}
          </p>
        )}
        <div className={styles.rowActions}>
          <Button size="sm" variant="ghost" onClick={() => onNavigate(question, false)}>
            <Icon name="link" />
            {t('queueGoToChannel')}
          </Button>
          {answer === undefined && (
            <Button size="sm" variant="ghost" disabled={sending} onClick={dismiss}>
              {t('queueDismiss')}
            </Button>
          )}
        </div>
      </article>
    </li>
  );
}
