import { useBackends } from '@/features/runtime';
import { SYSTEM_ID } from '@/shared/types/domain';
import { Button } from '@/shared/ui';
import { startCliUpdate, useCliUpdateStore } from '../cliUpdateStore';
import type { UpdateSignal } from '../model/a2uiUpdate';
import type { ChoiceGate } from '../model/choiceRead';
import { useChatStore } from '../store';
import { t } from '../i18n';
import styles from './ChoiceBlock.module.css';

/** 押せない理由。新しい発言があること（closed）は、質問ではないので関係しない */
const BLOCKED_NOTES: Partial<Record<ChoiceGate, 'choiceDeleted' | 'choiceOutside' | 'cliUpdateArchived'>> = {
  deleted: 'choiceDeleted',
  outside: 'choiceOutside',
  archived: 'cliUpdateArchived',
};

export interface CliUpdateBlockProps {
  signal: UpdateSignal;
  gate: ChoiceGate;
  channelId: string;
  messageId: string;
}

type UpdateState = 'ready' | 'updating' | 'failed' | 'done';
const LABELS = {
  ready: 'cliUpdateButton',
  updating: 'cliUpdateRunning',
  failed: 'cliUpdateRetry',
  done: 'cliUpdateDone',
} as const satisfies Record<UpdateState, string>;

/** お知らせの返信があれば完了（開き直しても変わらない）。なければ、この画面で最後に押した結果から決める */
function useUpdateState(channelId: string, messageId: string): { state: UpdateState; message: string | undefined } {
  const updating = useCliUpdateStore((store) => store.running === messageId);
  const report = useCliUpdateStore((store) => store.reports[messageId]);
  const noticed = useChatStore((store) =>
    (store.logs[channelId]?.messages ?? []).some(
      (message) => message.authorId === SYSTEM_ID && message.replyToId === messageId,
    ),
  );
  const message = report?.message;
  if (noticed || report?.status === 'updated' || report?.status === 'latest') return { state: 'done', message };
  if (updating) return { state: 'updating', message: t('cliUpdateWaiting') };
  return { state: report?.status === 'failed' ? 'failed' : 'ready', message };
}

/** CLI の更新ボタン（docs/design.md §7.2）。AI が書くのは合図だけで、更新するもの・文言はバックエンドの申告とアプリが決める */
export function CliUpdateBlock({ signal, gate, channelId, messageId }: CliUpdateBlockProps) {
  const backend = useBackends().find((candidate) => candidate.setup.update?.signal === signal);
  const anyRunning = useCliUpdateStore((store) => store.running !== null);
  const { state, message } = useUpdateState(channelId, messageId);
  const cli = backend?.setup.update?.cli;
  if (!backend || !cli) {
    return (
      <div className={styles.choices}>
        <p className={styles.note}>{t('cliUpdateUnavailable')}</p>
      </div>
    );
  }

  const blocked = state === 'done' ? undefined : BLOCKED_NOTES[gate];
  return (
    <div className={styles.choices} data-cli-update={state}>
      <div className={styles.buttons}>
        <Button
          size="sm"
          className={styles.choice}
          disabled={state === 'done' || blocked !== undefined || anyRunning}
          aria-busy={state === 'updating'}
          onClick={() => void startCliUpdate({ channelId, messageId, backendId: backend.id })}
        >
          {t(LABELS[state], { cli })}
        </Button>
      </div>
      <p className={styles.note} role="status">
        {blocked ? t(blocked) : message}
      </p>
    </div>
  );
}
