import { useEffect, useRef, useState } from 'react';
import { selectChannel, useChannels, useChannelsStore } from '@/features/channels';
import { Button, Dialog, Icon, notifyInfo } from '@/shared/ui';
import { loadChoiceQueue, pickedAnswer, useChoiceQueueStore, type QueuedQuestion } from '../choiceQueueStore';
import { startOtherReply } from '../choiceStore';
import { useJumpStore } from '../jump';
import { t } from '../i18n';
import { loadThroughMessage } from '../store';
import { useAuthorResolver } from '../hooks/useAuthorResolver';
import { choiceGate } from '../model/choiceRead';
import { ChoiceQueueCard, type QueueItem } from './ChoiceQueueCard';
import styles from './ChoiceQueue.module.css';

export function ChoiceQueueButton() {
  const [open, setOpen] = useState(false);
  const [navigation, setNavigation] = useState<{ question: QueuedQuestion; other: boolean } | null>(null);
  const channels = useChannels();
  const resolveAuthor = useAuthorResolver();
  const queue = useChoiceQueueStore();
  const byId = new Map(channels.map((channel) => [channel.id, channel]));
  const pending: QueueItem[] = [];
  const answered: QueueItem[] = [];

  for (const question of queue.questions.values()) {
    const channel = byId.get(question.channelId);
    if (!channel || queue.closed.has(question.messageId)) continue;
    const answer = pickedAnswer(queue, question);
    const author = resolveAuthor(question.authorId);
    const target = { id: question.messageId, authorId: question.authorId, seq: question.seq };
    if (answer === undefined && choiceGate(target, author, channel, target.id) !== 'open') continue;
    const item = { channel, question, answer, author };
    (answer === undefined ? pending : answered).push(item);
  }

  useEffect(() => void loadChoiceQueue(), []);
  useEffect(() => {
    if (!navigation) return;
    let cancelled = false;
    const { question, other } = navigation;
    const stillActive = () => !cancelled && useChannelsStore.getState().activeId === question.channelId;
    // Composer の登録と、ダイアログが元のフォーカスを戻す処理が済んでから動く。
    queueMicrotask(() => {
      if (!stillActive()) return;
      if (other) startOtherReply(question, true);
      void loadThroughMessage(question.channelId, question.messageId, stillActive).then((loaded) => {
        if (!stillActive()) return;
        if (loaded)
          useJumpStore.setState({ queuedJump: { channelId: question.channelId, messageId: question.messageId } });
        else notifyInfo(t('notLoaded'));
      });
    });
    return () => {
      cancelled = true;
    };
  }, [navigation]);

  const goToQuestion = (question: QueuedQuestion, other: boolean) => {
    selectChannel(question.channelId);
    setOpen(false);
    setNavigation({ question, other });
  };

  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className={styles.entry}
        title={t('queueTitle')}
        aria-label={pending.length ? t('queueButtonCount', { count: pending.length }) : t('queueTitle')}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Icon name="file" />
        <span className={styles.entryLabel}>{t('queueTitle')}</span>
        {pending.length > 0 && (
          <span className={styles.badge} aria-hidden="true">
            {pending.length}
          </span>
        )}
      </Button>
      {open && (
        <ChoiceQueueDialog
          pending={pending}
          answered={answered}
          status={queue.status}
          onClose={() => setOpen(false)}
          onNavigate={goToQuestion}
        />
      )}
    </>
  );
}

function ChoiceQueueDialog({
  pending,
  answered,
  status,
  onClose,
  onNavigate,
}: {
  pending: QueueItem[];
  answered: QueueItem[];
  status: ReturnType<typeof useChoiceQueueStore.getState>['status'];
  onClose: () => void;
  onNavigate: (question: QueuedQuestion, other: boolean) => void;
}) {
  const [showAnswered, setShowAnswered] = useState(false);
  const filters = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const items = (showAnswered ? answered : pending).sort((a, b) => b.question.seq - a.question.seq);

  useEffect(() => {
    // 送信や閉じる操作でフォーカス中のカードが外れた場合。
    if (body.current && document.activeElement === document.body) {
      filters.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    }
  }, [items.length]);

  return (
    <Dialog title={t('queueTitle')} size="md" onClose={onClose}>
      <div className={styles.filters} ref={filters} role="group" aria-label={t('queueFilter')}>
        <Button data-autofocus="" variant="ghost" aria-pressed={!showAnswered} onClick={() => setShowAnswered(false)}>
          {t('queuePending')}
          <span className={styles.badge}>{pending.length}</span>
        </Button>
        <Button variant="ghost" aria-pressed={showAnswered} onClick={() => setShowAnswered(true)}>
          {t('choiceAnswered')}
        </Button>
      </div>
      <div className={styles.content} ref={body}>
        {status === 'error' && (
          <div className={styles.status} role="status">
            {t('queueLoadFailed')}
            <Button variant="ghost" size="sm" onClick={() => void loadChoiceQueue()}>
              {t('queueRetry')}
            </Button>
          </div>
        )}
        {items.length > 0 && (
          <ul className={styles.list}>
            {items.map((item) => (
              <ChoiceQueueCard key={item.question.messageId} {...item} onNavigate={onNavigate} />
            ))}
          </ul>
        )}
        {status === 'loading' && (
          <p className={styles.status} role="status">
            {t('queueLoading')}
          </p>
        )}
        {items.length === 0 && status === 'ready' && (
          <p className={styles.empty} role="status">
            {t(showAnswered ? 'queueEmptyAnswered' : 'queueEmptyPending')}
          </p>
        )}
      </div>
    </Dialog>
  );
}
