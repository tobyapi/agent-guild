import { useId } from 'react';
import type { ReactNode } from 'react';
import { cx } from '@/shared/lib/cx';
import { IconButton } from './Button';
import { Icon } from './Icon';
import { Lamp } from './Lamp';
import styles from './SideSection.module.css';
import { VisuallyHidden } from './VisuallyHidden';
import { t } from './i18n';

/** 中の動き: 実行中の人・ジョブがいる / 順番待ちだけ / なし */
export type SideGroupActivity = 'running' | 'waiting' | null;

export interface SideGroupProps {
  title: string;
  open: boolean;
  onToggle: () => void;
  /** 閉じている間だけ、見出しの灯で中の動きを知らせる（開いていれば中の行の灯で分かる） */
  activity?: SideGroupActivity;
  /** 見出しの右端の「＋」（ホバーかフォーカス中だけ見せる。閉じていても使える） */
  onAdd?: () => void;
  addLabel?: string;
  children?: ReactNode;
}

/** サイドバーの開閉できるまとまり（チャンネル・メンバー）。中身は閉じている間も残し、hidden で画面と読み上げから外す */
export function SideGroup({ title, open, onToggle, activity = null, onAdd, addLabel, children }: SideGroupProps) {
  const id = useId();
  const shown = open ? null : activity;
  return (
    <section className={styles.section} aria-labelledby={`${id}-title`}>
      <div className={cx(styles.head, styles.groupHead)}>
        <h2 className={styles.groupTitle}>
          <button
            type="button"
            className={styles.toggle}
            aria-expanded={open}
            aria-controls={`${id}-panel`}
            onClick={onToggle}
          >
            <Icon name="chevron" className={styles.chevron} />
            <span id={`${id}-title`} className={styles.title}>
              {title}
            </span>
            {shown && <Lamp waiting={shown === 'waiting'} />}
            {shown && <VisuallyHidden>{t(shown === 'running' ? 'groupRunning' : 'groupWaiting')}</VisuallyHidden>}
          </button>
        </h2>
        {onAdd && (
          <IconButton className={styles.add} label={addLabel ?? t('add')} onClick={onAdd}>
            <Icon name="plus" />
          </IconButton>
        )}
      </div>
      <div id={`${id}-panel`} hidden={!open}>
        {children}
      </div>
    </section>
  );
}
