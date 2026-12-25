// 利用枠の読み直しの時機: 起動時（実行環境の準備ができたとき）・表示中は15分ごと・画面に戻ったとき（前回から5分以上）。
import { useEffect } from 'react';
import { POLL_INTERVAL_MS, shouldRefresh, type RefreshReason } from '../model/quota';
import { lastQuotaRefresh, refreshQuotas } from '../quotaStore';

const visible = () => typeof document === 'undefined' || document.visibilityState === 'visible';

/** enabled が true の間だけ読み直す（ランナーが ready のとき）。失敗は次の機会に任せる */
export function useQuotaRefresh(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return undefined;
    const run = (reason: RefreshReason) => {
      if (shouldRefresh(reason, Date.now(), lastQuotaRefresh())) void refreshQuotas().catch(() => {});
    };
    const onResume = () => {
      if (visible()) run('resume');
    };
    run('mount');
    const timer = setInterval(() => {
      if (visible()) run('interval');
    }, POLL_INTERVAL_MS);
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
    };
  }, [enabled]);
}
