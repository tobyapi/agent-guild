import { Button, Dialog } from '@/shared/ui';
import { t } from '../i18n';
import type { LedgerChannel } from '../model/ledger';
import { closeMemoryLedger, retryMemoryLedger, useMemoryStore } from '../store';
import type { LedgerTarget } from '../store';
import { LedgerView } from './LedgerView';
import styles from './Ledger.module.css';

export interface MemoryLedgerDialogProps {
  /** 範囲の表示と選択に使うチャンネル（この feature はチャンネルの一覧を読まず、呼び出し側から受け取る） */
  channels: ReadonlyArray<LedgerChannel>;
}

/** 記憶の手帳。openMemoryLedger で開く相手が決まっている間だけ描き、閉じると closeMemoryLedger を呼ぶ */
export function MemoryLedgerDialog({ channels }: MemoryLedgerDialogProps) {
  const target = useMemoryStore((state) => state.target);
  if (!target) return null;
  // 相手が変わったら、開いている作業の場所や入力を持ち越さない
  return <LedgerDialog key={target.agentId} target={target} channels={channels} />;
}

function LedgerDialog({ target, channels }: { target: LedgerTarget; channels: ReadonlyArray<LedgerChannel> }) {
  const ledger = useMemoryStore((state) => state.ledger);
  const failed = useMemoryStore((state) => state.ledgerFailed);
  return (
    <Dialog
      title={t('ledgerTitle', { name: target.name })}
      description={t('ledgerDescription', { name: target.name })}
      size="lg"
      onClose={closeMemoryLedger}
    >
      {ledger ? (
        <LedgerView target={target} ledger={ledger} stale={failed} channels={channels} />
      ) : failed ? (
        <div className={styles.state}>
          <p role="alert">{t('loadFailed')}</p>
          <Button variant="primary" onClick={retryMemoryLedger}>
            {t('retry')}
          </Button>
        </div>
      ) : (
        <p role="status" className={styles.state}>
          {t('loading')}
        </p>
      )}
    </Dialog>
  );
}
