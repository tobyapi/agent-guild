import { useEffect, useState } from 'react';
import type { ApiKeySpec, BackendInfo } from '@/shared/types/domain';
import { Button, ConfirmDialog, Icon, reportError, TextField } from '@/shared/ui';
import { settingsApi } from '../api';
import { tBackends as t } from '../i18n/backends';
import styles from './BackendsSection.module.css';

type KeyStatus = { source: 'saved' | 'environment' | 'unset'; supported: boolean };
const SOURCE_KEYS = { saved: 'keySaved', environment: 'keyEnvironment', unset: 'keyUnset' } as const;

function parseStatus(text: string): KeyStatus {
  const value: unknown = JSON.parse(text);
  if (
    typeof value !== 'object' ||
    value === null ||
    !('source' in value) ||
    !('supported' in value) ||
    typeof value.supported !== 'boolean' ||
    typeof value.source !== 'string' ||
    !['saved', 'environment', 'unset'].includes(value.source)
  ) {
    throw new Error('Invalid credential status');
  }
  return { source: value.source as KeyStatus['source'], supported: value.supported };
}

function useApiKeySettings(backendId: string) {
  const [key, setKey] = useState('');
  const [status, setStatus] = useState<KeyStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    void settingsApi
      .backendApiKey(backendId, 'status')
      .then((text) => {
        if (active) setStatus(parseStatus(text));
      })
      .catch(() => {
        if (active) setFailure(t('keyStoreUnavailable'));
      });
    return () => {
      active = false;
    };
  }, [backendId, attempt]);

  async function change(action: 'set' | 'delete') {
    setBusy(true);
    setFailure('');
    setMessage('');
    const submitted = action === 'set' ? key : undefined;
    setKey('');
    try {
      const text = await settingsApi.backendApiKey(backendId, action, submitted);
      setStatus(parseStatus(text));
      if (!settingsApi.preview) setMessage(action === 'set' ? t('keySavedMessage') : t('keyDeletedMessage'));
    } catch {
      setFailure(t('keyChangeFailed'));
    } finally {
      setBusy(false);
    }
  }

  return {
    key,
    setKey,
    status,
    busy,
    message,
    change,
    failure,
    retry: () => {
      setFailure('');
      retry(attempt + 1);
    },
  };
}

interface Props {
  backend: BackendInfo;
  spec: ApiKeySpec;
  disabled?: boolean;
}

type KeyState = ReturnType<typeof useApiKeySettings>;

export function ApiKeySettings(props: Props) {
  const state = useApiKeySettings(props.backend.id);
  const { status, message, failure, retry } = state;
  const { url: keyUrl, envVar } = props.spec;
  return (
    <div className={styles.stack}>
      <div className={styles.actions}>
        {status && <b>{t(SOURCE_KEYS[status.source])}</b>}
        {!status && !failure && <span role="status">{t('keyChecking')}</span>}
        {keyUrl && (
          <Button size="sm" variant="link" onClick={() => void settingsApi.openUrl(keyUrl).catch(reportError)}>
            <Icon name="link" />
            {t('getKey')}
          </Button>
        )}
      </div>
      {status?.supported === false ? <p>{t('keyWindowsOnly', { envVar })}</p> : <KeyForm {...props} state={state} />}
      {failure && (
        <div role="alert" className={styles.actions}>
          {failure}
          {!status && (
            <Button size="sm" onClick={retry}>
              {t('retry')}
            </Button>
          )}
        </div>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}

function usesCliLogin({ manualCli, login }: BackendInfo['setup']) {
  return manualCli && (login || manualCli.loginCommand);
}

function KeyForm({ backend, spec, disabled, state }: Props & { state: KeyState }) {
  const { envVar, issuer: label = backend.label } = spec;
  const { key, setKey, status, busy, change } = state;
  const blocked = busy || disabled || !status?.supported;
  const saved = status?.source === 'saved';
  const canSubmit = !blocked && Boolean(key.trim());
  const priority = usesCliLogin(backend.setup);
  return (
    <>
      <TextField
        label={t('keyLabel', { backend: label })}
        type="password"
        autoComplete="new-password"
        spellCheck={false}
        value={key}
        onChange={setKey}
        disabled={blocked}
        maxLength={2560}
        hint={t(settingsApi.preview ? 'preview' : 'keyHint')}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && canSubmit) {
            event.preventDefault();
            void change('set');
          }
        }}
      />
      <div className={styles.actions}>
        <Button size="sm" variant="primary" disabled={!canSubmit} onClick={() => void change('set')}>
          {saved ? t('keyUpdate') : t('keySave')}
        </Button>
        {saved && <DeleteKey backend={backend} blocked={blocked} onDelete={() => void change('delete')} />}
        {busy && <span role="status">{t('checking')}</span>}
      </div>
      <p>{t(priority ? 'keyPriority' : 'keyStatusLine', { envVar })}</p>
    </>
  );
}

function DeleteKey({ backend, blocked, onDelete }: { backend: BackendInfo; blocked: boolean; onDelete: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <Button size="sm" variant="danger" disabled={blocked} onClick={() => setConfirm(true)}>
        {t('keyDelete')}
      </Button>
      {confirm && (
        <ConfirmDialog
          danger
          title={t('keyDeleteTitle', { backend: backend.label })}
          message={t('keyDeleteHint')}
          confirmLabel={t('keyDelete')}
          onCancel={() => setConfirm(false)}
          onConfirm={() => {
            setConfirm(false);
            onDelete();
          }}
        />
      )}
    </>
  );
}
