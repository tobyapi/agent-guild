import { useId } from 'react';
import { formatDateTime, isoTime } from '@/shared/lib/time';
import { Icon, IconButton } from '@/shared/ui';
import type { MemoryCard } from '@/shared/types/domain';
import type { BoardActions } from '../hooks/useBoardActions';
import { focusKey } from '../hooks/useFocusReturn';
import { tBoard } from '../i18n/board';
import type { LineAuthor } from '../model/board';
import { BoardEditForm } from './BoardForms';
import styles from './Board.module.css';

export interface BoardLineProps {
  line: MemoryCard;
  author: LineAuthor;
  actions: BoardActions;
}

function authorLabel(author: LineAuthor): string {
  switch (author.type) {
    case 'you':
      return tBoard('authorYou');
    case 'unknown':
      return tBoard('authorUnknown');
    case 'agent':
      return author.deleted ? tBoard('authorDeleted', { name: author.name }) : author.name;
  }
}

/** 黒板の1行: 本文・書いた人と時刻・直す／消す（直しているあいだは、その場で編集のフォームになる） */
export function BoardLine({ line, author, actions }: BoardLineProps) {
  const bodyId = useId();
  if (actions.editingId === line.id) {
    return (
      <li className={styles.editing}>
        <BoardEditForm line={line} onDone={actions.closeEdit} />
      </li>
    );
  }
  return (
    <li className={styles.line}>
      <p id={bodyId} className={styles.body}>
        {line.body}
      </p>
      <p className={styles.meta}>
        <span>{authorLabel(author)}</span>
        <time dateTime={isoTime(line.createdAt)}>{formatDateTime(line.createdAt)}</time>
      </p>
      <div className={styles.actions}>
        <IconButton
          label={tBoard('editLine')}
          aria-describedby={bodyId}
          data-focus-key={focusKey.edit(line.id)}
          onClick={() => actions.openEdit(line)}
        >
          <Icon name="edit" />
        </IconButton>
        <IconButton
          label={tBoard('deleteLine')}
          aria-describedby={bodyId}
          data-focus-key={focusKey.remove(line.id)}
          onClick={() => actions.askDelete(line)}
        >
          <Icon name="trash" />
        </IconButton>
      </div>
    </li>
  );
}
