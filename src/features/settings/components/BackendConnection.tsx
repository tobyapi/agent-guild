import { useEffect, useRef, useState } from 'react';
import { applyLatestBackendSnapshot, BackendStatus, useCheckingBackends, useLoggingIn } from '@/features/runtime';
import type { BackendInfo } from '@/shared/types/domain';
import { Button, Icon, reportError } from '@/shared/ui';
import { settingsApi } from '../api';
import { tBackends as t } from '../i18n/backends';
import { ApiKeySettings } from './ApiKeySettings';
import { BackendInstallGuide, CommandLine } from './BackendInstallGuide';
import styles from './BackendsSection.module.css';

function showStatus({ status, setup }: BackendInfo) {
  return (
    status !== 'needs_auth' ||
    !!setup.login ||
    !setup.apiKey ||
    setup.authMode === 'desktop' ||
    !!setup.manualCli?.loginCommand
  );
}

export function BackendConnection({ backend }: { backend: BackendInfo }) {
  const { setup, status } = backend;
  const [pending, setPending] = useState(false);
  const checking = useCheckingBackends();
  const login = useLoggingIn() === backend.id;
  const manualLogin = setup.authMode === 'desktop' ? setup.install?.loginCommand : setup.manualCli?.loginCommand;
  async function changeMode(mode: 'desktop' | 'api') {
    if (pending || mode === setup.authMode) return;
    setPending(true);
    try {
      await settingsApi.setBackendAuthMode(backend.id, mode);
      await applyLatestBackendSnapshot();
    } catch (error) {
      reportError(error);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.details}>
      {setup.authMode && (
        <div className={styles.actions}>
          <div className={styles.mode} role="group" aria-label={t('authModeLabel', { backend: backend.label })}>
            {(['desktop', 'api'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={setup.authMode === mode}
                disabled={pending || login || checking}
                onClick={() => void changeMode(mode)}
              >
                {t(mode === 'desktop' ? 'authDesktop' : 'authApi')}
              </button>
            ))}
          </div>
          {pending && <span role="status">{t('checking')}</span>}
        </div>
      )}
      {showStatus(backend) && <BackendStatus backend={backend} detailsOnly />}
      {status === 'needs_auth' && !setup.login && manualLogin && (
        <CommandLine command={manualLogin} label={t('terminalLogin')} />
      )}
      {status === 'unavailable' && <InstallHelp backend={backend} />}
      <KeyOptions backend={backend} disabled={pending || login} />
    </div>
  );
}

function KeyOptions({ backend, disabled }: { backend: BackendInfo; disabled: boolean }) {
  const [showKey, setShowKey] = useState(false);
  const keyPanel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (showKey) keyPanel.current?.scrollIntoView?.({ block: 'nearest' });
  }, [showKey]);
  const { setup } = backend;
  if (!setup.apiKey || setup.authMode === 'desktop') return null;
  const optionalKey = !setup.authMode && !!setup.login;
  return (
    <>
      {optionalKey && (
        <div>
          <Button size="sm" aria-expanded={showKey} onClick={() => setShowKey(!showKey)} disabled={disabled}>
            <Icon className={styles.chevron} name="chevron" /> {t('keyOptions')}
          </Button>
        </div>
      )}
      {(!optionalKey || showKey) && (
        <div ref={keyPanel}>
          <ApiKeySettings backend={backend} spec={setup.apiKey} disabled={disabled} />
        </div>
      )}
    </>
  );
}

function InstallHelp({ backend }: { backend: BackendInfo }) {
  const { install, manualCli } = backend.setup;
  if (install) return <BackendInstallGuide backend={backend} guide={install} />;
  if (!manualCli) return null;
  return (
    <div>
      <Button size="sm" onClick={() => void settingsApi.openUrl(manualCli.docsUrl).catch(reportError)}>
        <Icon name="book" />
        {t('officialSteps', { publisher: backend.label })}
      </Button>
    </div>
  );
}
