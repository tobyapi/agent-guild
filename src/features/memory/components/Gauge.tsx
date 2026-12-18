import { useId } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { t } from '../i18n';
import { formatCount } from '../model/format';
import type { GaugeReading } from '../model/gauge';
import styles from './Gauge.module.css';

export interface GaugeProps {
  label: string;
  reading: GaugeReading;
  /** 何の量か・上限が何を意味するか（帯の下の説明） */
  note: ReactNode;
  /** 上限を超えたときの知らせ（省けば「上限を超えています。」） */
  overNote?: string;
  /** 上限に近づいても知らせない（上限が「あふれ」を意味しない量。例: 1回の想起の上限に対するエピソードの合計） */
  calm?: boolean;
}

function statusOf(level: GaugeReading['level'], overNote: string | undefined): string | null {
  if (level === 'over') return overNote ?? t('gaugeOver');
  return level === 'near' ? t('gaugeNear') : null;
}

/**
 * 量の目安の帯: 名前・「使用 / 上限」・帯・説明。
 * 読み上げには meter として伝え（値は上限で頭打ち、文面は実際の数）、上限が近い・超えたことは色だけでなく言葉でも知らせる
 */
export function Gauge({ label, reading, note, overNote, calm }: GaugeProps) {
  const labelId = useId();
  const noteId = useId();
  const level = calm ? 'ok' : reading.level;
  const value = t('gaugeValue', { used: formatCount(reading.used), limit: formatCount(reading.limit) });
  const status = statusOf(level, overNote);
  return (
    <div className={styles.gauge} data-level={level}>
      <div className={styles.head}>
        <span id={labelId} className={styles.label}>
          {label}
        </span>
        <span className={styles.value}>{value}</span>
      </div>
      <div
        className={styles.track}
        role="meter"
        aria-labelledby={labelId}
        aria-describedby={noteId}
        aria-valuemin={0}
        aria-valuemax={reading.limit}
        aria-valuenow={Math.min(reading.used, reading.limit)}
        aria-valuetext={value}
        style={{ '--gauge-fill': `${reading.ratio * 100}%` } as CSSProperties}
      >
        <span className={styles.fill} />
      </div>
      <p id={noteId} className={styles.note}>
        {status && <strong className={styles.status}>{status}</strong>}
        {note}
      </p>
    </div>
  );
}
