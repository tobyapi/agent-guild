import { useId } from 'react';
import type { ReactNode } from 'react';
import { Icon } from '@/shared/ui';
import type { MemoryCard } from '@/shared/types/domain';
import { focusKey } from '../hooks/useFocusReturn';
import type { LedgerActions } from '../hooks/useLedgerActions';
import { t } from '../i18n';
import type { LedgerChannel, LedgerSections } from '../model/ledger';
import { MemoryCardRow } from './MemoryCardRow';
import styles from './Ledger.module.css';

export interface LedgerListsProps {
  sections: LedgerSections;
  actions: LedgerActions;
  channels: ReadonlyArray<LedgerChannel>;
  coreLimit: number;
}

/** 刻印・エピソード・氷室の3つの区画（氷室ははじめ畳んでおき、件数だけ見せる） */
export function LedgerLists({ sections, actions, channels, coreLimit }: LedgerListsProps) {
  const rows = (cards: readonly MemoryCard[]) =>
    cards.map((card) => (
      <MemoryCardRow key={card.id} card={card} actions={actions} channels={channels} coreLimit={coreLimit} />
    ));
  return (
    <>
      <Section title={t('sectionCore')} note={t('sectionCoreNote')} count={sections.core.length}>
        {rows(sections.core)}
      </Section>
      <Section title={t('sectionEpisodes')} note={t('sectionEpisodesNote')} count={sections.episodes.length}>
        {rows(sections.episodes)}
      </Section>
      <details className={styles.archive}>
        <summary className={styles.summary} data-focus-key={focusKey.archive}>
          {t('sectionArchive')}
          <span className={styles.count}>{sections.archived.length}</span>
          <Icon name="chevron" className={styles.chevron} />
        </summary>
        <div className={styles.section}>
          <p className={styles.note}>{t('sectionArchiveNote')}</p>
          <ul className={styles.list}>{rows(sections.archived)}</ul>
        </div>
      </details>
    </>
  );
}

function Section({
  title,
  note,
  count,
  children,
}: {
  title: string;
  note: string;
  count: number;
  children: ReactNode;
}) {
  const headingId = useId();
  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.heading}>
        {title}
        <span className={styles.count}>{count}</span>
      </h3>
      <p className={styles.note}>{note}</p>
      <ul className={styles.list}>{children}</ul>
    </section>
  );
}
