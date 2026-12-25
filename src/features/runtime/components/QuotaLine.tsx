// チャットの下端の一行: このチャンネルのエージェントが使う AI のうち、いちばん残りの少ない枠だけを出す。
// 例「Codex 週 残り18%・金 10:00に回復」。20%以下は目立たせる。押すと設定の一覧を開く。
import { useState } from 'react';
import { useLanguage } from '@/shared/i18n';
import { useBackends } from '../hooks/useRuntime';
import { t } from '../i18n';
import { isLow, tightestWindow } from '../model/quota';
import { useQuotaStore } from '../quotaStore';
import { windowSummary } from './QuotaParts';
import styles from './Quota.module.css';

export function QuotaLine({ backendIds, onOpen }: { backendIds: readonly string[]; onOpen: () => void }) {
  const language = useLanguage();
  const [now] = useState(Date.now);
  const backends = useBackends();
  const quotas = useQuotaStore((state) => state.quotas);
  const relevant = quotas.filter((reading) => backendIds.includes(reading.backend));
  if (relevant.length === 0 || relevant.every((reading) => reading.state === 'local')) return null;
  const tight = tightestWindow(relevant);
  const label = tight
    ? (backends.find((item) => item.id === tight.reading.backend)?.label ?? tight.reading.backend)
    : '';
  const low = tight !== null && isLow(tight.window);
  const text = tight ? `${label} ${windowSummary(tight.window, now, language)}` : t('quotaLineUnknown');
  return (
    <button
      type="button"
      className={low ? `${styles.line} ${styles.low}` : styles.line}
      onClick={onOpen}
      title={t('quotaOpenSettings')}
    >
      {low && <b className={styles.lowLabel}>{t('quotaLow')}</b>}
      <span>{text}</span>
    </button>
  );
}
