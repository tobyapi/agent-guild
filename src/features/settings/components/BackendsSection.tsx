import { useEffect, useId, useRef, useState } from 'react';
import {
  backendStatusWord,
  refreshBackends,
  useBackends,
  useCheckingBackends,
  useRuntimeStatus,
} from '@/features/runtime';
import type { BackendInfo } from '@/shared/types/domain';
import { Button, Icon, reportError } from '@/shared/ui';
import { tBackends as t } from '../i18n/backends';
import { BackendConnection } from './BackendConnection';
import styles from './BackendsSection.module.css';

// CLI を使うツール、直接 API を使うツール、ローカルアプリの順。状態が変わっても行は移動しない。
function order({ setup, local }: BackendInfo) {
  if (setup.authMode) return 0;
  if (setup.manualCli) return 1;
  if (setup.install) return 2;
  return local ? 4 : 3;
}

function method({ setup, local, id }: BackendInfo) {
  if (local) return t('local');
  if (setup.authMode) return t(setup.authMode === 'api' ? 'authApi' : 'authDesktop');
  if (setup.manualCli) return 'CLI (' + setup.manualCli.binary + ')';
  if (setup.install && setup.apiKey) return setup.install.cli + ' + ' + t('authApi');
  if (setup.apiKey) return setup.apiKey.issuer ? setup.apiKey.issuer + ' API' : t('authApi');
  return id;
}

export function BackendsSection({ initialId = null }: { initialId?: string | null }) {
  const backends = useBackends();
  const checking = useCheckingBackends();
  const runtime = useRuntimeStatus();
  const [selected, select] = useState(initialId);
  const ready = backends.filter(({ status }) => status === 'ready').length;
  if (!backends.length) return <p role="status">{runtime.message || t('waitingForRuntime')}</p>;
  return (
    <div className={styles.connections}>
      <div className={styles.header}>
        <div>
          <h3>
            {t('heading')} <span role="status">{t('count', { ready, total: backends.length })}</span>
          </h3>
          <p>{t('intro')}</p>
        </div>
        <Button size="sm" onClick={() => void refreshBackends().catch(reportError)} disabled={checking}>
          <Icon name="refresh" />
          {checking ? t('checking') : t('recheckAll')}
        </Button>
      </div>
      <ul className={styles.list}>
        {[...backends]
          .sort((a, b) => order(a) - order(b))
          .map((backend) => (
            <ConnectionRow
              key={backend.id}
              backend={backend}
              open={selected === backend.id}
              toggle={() => select(selected === backend.id ? null : backend.id)}
            />
          ))}
      </ul>
    </div>
  );
}

function ConnectionRow({ backend, open, toggle }: { backend: BackendInfo; open: boolean; toggle: () => void }) {
  const panelId = useId();
  const row = useRef<HTMLLIElement>(null);
  const { setup, status } = backend;
  const label = setup.authMode && setup.install ? setup.install.cli : backend.label;
  useEffect(() => {
    if (open) row.current?.scrollIntoView?.({ block: 'nearest' });
  }, [open, setup.authMode]);
  return (
    <li className={styles.row} ref={row} data-open={open}>
      <button type="button" className={styles.toggle} onClick={toggle} aria-expanded={open} aria-controls={panelId}>
        <span className={styles.name}>{label}</span>
        <span className={styles.method}>{method(backend)}</span>
        <span className={styles.status} data-status={status}>
          <span className={styles.dot} />
          {status === 'unavailable' ? t('review') : backendStatusWord(status, setup)}
        </span>
        <Icon className={styles.chevron} name="chevron" />
      </button>
      <div hidden={!open} id={panelId}>
        {open && <BackendConnection backend={backend} />}
      </div>
    </li>
  );
}
