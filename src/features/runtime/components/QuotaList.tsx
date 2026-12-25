// 設定の「使用量と残量」: ログイン（account）ごとに1行。同じログインを使うエージェントは人数を添えるだけで、枠は1つ。
import { useState } from 'react';
import { useLanguage } from '@/shared/i18n';
import { Button, reportError } from '@/shared/ui';
import { useBackends } from '../hooks/useRuntime';
import { t } from '../i18n';
import { formatReset, sharedAgentCount, uniqueAccounts } from '../model/quota';
import { refreshQuotas, useQuotaStore } from '../quotaStore';
import { QuotaWindowRow, stateText, tokensText } from './QuotaParts';
import styles from './Quota.module.css';

/** agentBackends: 削除されていないエージェントのバックエンド（人数を数える） */
export function QuotaList({ agentBackends }: { agentBackends: readonly string[] }) {
  const language = useLanguage();
  const backends = useBackends();
  const quotas = useQuotaStore((state) => state.quotas);
  const refreshing = useQuotaStore((state) => state.refreshing);
  // 回復時刻を「今日」か「曜日つき」で出す基準（開いた時刻）
  const [now] = useState(Date.now);
  const rows = uniqueAccounts(quotas).flatMap((reading) => {
    const backend = backends.find((item) => item.id === reading.backend);
    return backend && backend.status !== 'unavailable' ? [{ reading, label: backend.label }] : [];
  });
  return (
    <>
      <div className={styles.action}>
        <Button size="sm" onClick={() => void refreshQuotas().catch(reportError)} disabled={refreshing}>
          {refreshing ? t('quotaRefreshing') : t('quotaRefresh')}
        </Button>
      </div>
      {rows.length === 0 && <p className={styles.help}>{t('quotaEmpty')}</p>}
      <ul className={styles.list}>
        {rows.map(({ reading, label }) => {
          const shared = sharedAgentCount(reading, agentBackends);
          const state = stateText(reading);
          const tokens = tokensText(reading, language);
          return (
            <li key={reading.account} className={styles.account}>
              <div className={styles.heading}>
                <b>{label}</b>
                {reading.plan && <span className={styles.meta}>{reading.plan}</span>}
                {shared > 0 && <span className={styles.meta}>{t('quotaShared', { count: shared })}</span>}
              </div>
              {state && <p className={styles.help}>{reading.detail ? `${state}（${reading.detail}）` : state}</p>}
              {reading.windows.length > 0 && (
                <ul className={styles.windows}>
                  {reading.windows.map((window) => (
                    <QuotaWindowRow key={`${window.period}:${window.label}`} window={window} now={now} />
                  ))}
                </ul>
              )}
              {tokens && <p className={styles.help}>{tokens}</p>}
              <p className={styles.meta}>
                {t('quotaObserved', { when: formatReset(reading.observedAt, now, language) })}
              </p>
            </li>
          );
        })}
      </ul>
    </>
  );
}
