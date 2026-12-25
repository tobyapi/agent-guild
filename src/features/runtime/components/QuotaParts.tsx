// 利用枠の表示の部品（一覧とチャット下端で共有）: 枠の名前・残り・回復時刻の1行と、状態の説明。
import { useLanguage } from '@/shared/i18n';
import type { QuotaPeriod, QuotaReading, QuotaWindow } from '@/shared/types/domain';
import { t } from '../i18n';
import { formatReset, formatTokens, isLow } from '../model/quota';
import styles from './Quota.module.css';

const PERIOD_KEYS = {
  five_hour: 'quotaPeriodFiveHour',
  daily: 'quotaPeriodDaily',
  weekly: 'quotaPeriodWeekly',
  monthly: 'quotaPeriodMonthly',
  other: 'quotaPeriodOther',
} as const satisfies Record<QuotaPeriod, string>;

/** 「週」「5時間 · Gemini models」など */
export function windowName(window: QuotaWindow): string {
  const period = t(PERIOD_KEYS[window.period]);
  return window.label ? `${period} · ${window.label}` : period;
}

/** 「週 残り18%・金 10:00に回復」 */
export function windowSummary(window: QuotaWindow, now: number, language: ReturnType<typeof useLanguage>): string {
  const remaining =
    window.remainingPercent === null
      ? t('quotaUnknownValue')
      : t('quotaRemaining', { percent: window.remainingPercent });
  const parts = [`${windowName(window)} ${remaining}`];
  if (window.limited) parts.push(t('quotaLimited'));
  if (window.resetsAt !== null) parts.push(t('quotaResets', { when: formatReset(window.resetsAt, now, language) }));
  return parts.join('・');
}

const STATE_KEYS = {
  unknown: 'quotaStateUnknown',
  local: 'quotaStateLocal',
  needs_auth: 'quotaStateNeedsAuth',
  unsupported: 'quotaStateUnsupported',
  error: 'quotaStateError',
} as const;

/** 値のない状態の説明（ok なら null） */
export function stateText(reading: QuotaReading): string | null {
  return reading.state === 'ok' ? null : t(STATE_KEYS[reading.state]);
}

export function tokensText(reading: QuotaReading, language: ReturnType<typeof useLanguage>): string | null {
  const tokens = reading.tokens;
  if (!tokens) return null;
  if (tokens.scope === 'since_start')
    return t('quotaTokensSinceStart', {
      input: formatTokens(tokens.inputTokens, language),
      output: formatTokens(tokens.outputTokens, language),
    });
  return tokens.scope === 'today' ? t('quotaTokensToday', { total: formatTokens(tokens.totalTokens, language) }) : null;
}

/** 枠1つの行（残りのバーつき）。20%以下は目立たせる */
export function QuotaWindowRow({ window, now }: { window: QuotaWindow; now: number }) {
  const language = useLanguage();
  const low = isLow(window);
  return (
    <li className={low ? `${styles.window} ${styles.low}` : styles.window}>
      <span>{windowSummary(window, now, language)}</span>
      {low && <b className={styles.lowLabel}>{t('quotaLow')}</b>}
      {window.remainingPercent !== null && (
        <span className={styles.bar} aria-hidden="true">
          <span className={styles.fill} style={{ inlineSize: `${window.remainingPercent}%` }} />
        </span>
      )}
    </li>
  );
}
