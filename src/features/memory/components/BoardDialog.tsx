import { useEffect, useState } from 'react';
import { errorMessage } from '@/shared/lib/errors';
import { Button, ConfirmDialog, Dialog, EmptyState } from '@/shared/ui';
import type { MemoryCard } from '@/shared/types/domain';
import { useBoardActions } from '../hooks/useBoardActions';
import { t } from '../i18n';
import { tBoard } from '../i18n/board';
import { lineAuthor } from '../model/board';
import type { BoardAuthor } from '../model/board';
import { boardUsage, readGauge } from '../model/gauge';
import { BOARD_LIMIT } from '../model/limits';
import { closeBoard, loadBoard, useMemoryStore } from '../store';
import { BoardComposer } from './BoardForms';
import { BoardLine } from './BoardLine';
import { Gauge } from './Gauge';
import styles from './Board.module.css';

export interface BoardDialogProps {
  channel: { id: string; name: string };
  agents: readonly BoardAuthor[];
  onClose: () => void;
}

/** チャンネルの黒板。開いているあいだは memory-changed で取り直し、閉じたら読んだ内容を捨てる */
export function BoardDialog({ channel, agents, onClose }: BoardDialogProps) {
  const lines = useMemoryStore((state) => state.boards[channel.id]);
  const [failure, setFailure] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    loadBoard(channel.id).catch((error: unknown) => {
      if (active) setFailure(errorMessage(error));
    });
    return () => {
      active = false;
      closeBoard(channel.id);
    };
  }, [channel.id, attempt]);

  const retry = () => {
    setFailure(null);
    setAttempt((count) => count + 1);
  };

  return (
    <Dialog title={tBoard('title')} description={tBoard('description', { name: channel.name })} onClose={onClose}>
      {lines ? (
        <BoardView channelId={channel.id} lines={lines} agents={agents} />
      ) : failure !== null ? (
        <div className={styles.state}>
          <p role="alert">{tBoard('loadFailed')}</p>
          <p className={styles.detail}>{failure}</p>
          <Button variant="primary" onClick={retry}>
            {t('retry')}
          </Button>
        </div>
      ) : (
        <p role="status" className={styles.state}>
          {tBoard('loading')}
        </p>
      )}
    </Dialog>
  );
}

interface BoardViewProps {
  channelId: string;
  lines: readonly MemoryCard[];
  agents: readonly BoardAuthor[];
}

/** 黒板の中身: 量の目安・行（古い順）・書き足す欄 */
function BoardView({ channelId, lines, agents }: BoardViewProps) {
  const actions = useBoardActions(lines);
  return (
    <div className={styles.board}>
      <Gauge label={tBoard('gauge')} reading={readGauge(boardUsage(lines), BOARD_LIMIT)} note={tBoard('gaugeNote')} />
      {lines.length === 0 ? (
        <EmptyState title={tBoard('emptyTitle')}>{tBoard('emptyBody')}</EmptyState>
      ) : (
        <ol className={styles.lines} aria-label={tBoard('linesLabel')}>
          {lines.map((line) => (
            <BoardLine key={line.id} line={line} author={lineAuthor(line, agents)} actions={actions} />
          ))}
        </ol>
      )}
      <BoardComposer channelId={channelId} />
      {actions.deleting && (
        <ConfirmDialog
          title={tBoard('deleteTitle')}
          message={
            <>
              <p className={styles.quote}>{actions.deleting.body}</p>
              <p>{tBoard('deleteMessage')}</p>
            </>
          }
          confirmLabel={tBoard('deleteConfirm')}
          danger
          busy={actions.removing}
          onConfirm={actions.confirmDelete}
          onCancel={actions.cancelDelete}
        />
      )}
    </div>
  );
}
