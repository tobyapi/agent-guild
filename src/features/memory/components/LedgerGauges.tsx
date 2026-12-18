import { useId } from 'react';
import type { MemoryLedger } from '@/shared/types/domain';
import { t } from '../i18n';
import { coreUsage, episodeUsage, readGauge } from '../model/gauge';
import { Gauge } from './Gauge';
import styles from './Ledger.module.css';

/**
 * プロンプトに入る量の目安: 刻印（毎回）・エピソード（1回の想起の上限に対する、現役の合計）・MEMORY.md（末尾だけ）。
 * エピソードは上限を超えても関係するものから選んで渡すだけなので、上限が近い・超えたとは知らせない
 */
export function LedgerGauges({ ledger, name }: { ledger: MemoryLedger; name: string }) {
  const headingId = useId();
  const { cards } = ledger;
  return (
    <section className={styles.gauges} aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.heading}>
        {t('gaugesTitle')}
      </h3>
      <div className={styles.gaugeGrid}>
        <Gauge
          label={t('gaugeCore')}
          reading={readGauge(coreUsage(cards), ledger.coreLimit)}
          note={t('gaugeCoreNote')}
        />
        <Gauge
          label={t('gaugeEpisodes')}
          reading={readGauge(episodeUsage(cards), ledger.episodeLimit)}
          note={t('gaugeEpisodesNote')}
          calm
        />
        <Gauge
          label={t('gaugeFile')}
          reading={readGauge(ledger.memoryFileChars, ledger.memoryFileLimit)}
          note={t('gaugeFileNote', { name })}
          overNote={t('gaugeFileOver')}
        />
      </div>
    </section>
  );
}
