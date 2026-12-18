import { useId } from 'react';
import type { ReactNode } from 'react';
import type { AgentDraft, DraftUpdate } from '../../model/draft';
import type { AgentErrors, AgentField } from '../../model/validation';
import styles from './Editor.module.css';

/** 各区画が受け取る入力と操作 */
export interface SectionProps {
  draft: AgentDraft;
  update: DraftUpdate;
  errors: AgentErrors;
  touch: (field: AgentField) => void;
}

export interface EditorSectionProps {
  title: string;
  /** 小見出しの下に添える一言（この区画で何を決めるか） */
  description?: string;
  children: ReactNode;
}

/** 編集ダイアログの区画（小見出し＋入力） */
export function EditorSection({ title, description, children }: EditorSectionProps) {
  const headingId = useId();
  const heading = (
    <h3 id={headingId} className={styles.sectionTitle}>
      {title}
    </h3>
  );
  return (
    <section className={styles.section} aria-labelledby={headingId}>
      {description ? (
        <div className={styles.sectionHead}>
          {heading}
          <p className={styles.help}>{description}</p>
        </div>
      ) : (
        heading
      )}
      {children}
    </section>
  );
}
