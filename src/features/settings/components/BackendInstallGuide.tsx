import { Button, Icon, notifyError, notifyInfo, reportError } from '@/shared/ui';
import type { BackendInfo, InstallGuide } from '@/shared/types/domain';
import { settingsApi } from '../api';
import { tBackends as t } from '../i18n/backends';
import { setUpBackend, useSettingsStore } from '../store';
import styles from './BackendsSection.module.css';

async function copyCommand(command: string) {
  try {
    await navigator.clipboard.writeText(command);
    notifyInfo(t('copied'));
  } catch {
    notifyError(t('copyFailed'));
  }
}

export function CommandLine({ command, label }: { command: string; label: string }) {
  return (
    <div className={styles.stack}>
      <p>{label}</p>
      <div className={styles.command}>
        <code>{command}</code>
        <Button size="sm" onClick={() => void copyCommand(command)}>
          <Icon name="copy" />
          {t('copyCommand')}
        </Button>
      </div>
    </div>
  );
}

export function BackendInstallGuide({ backend, guide }: { backend: BackendInfo; guide: InstallGuide }) {
  const settingUp = useSettingsStore((state) => state.settingUpBackend);
  const error = useSettingsStore((state) => state.setupErrors[backend.id]);
  const inProgress = settingUp === backend.id;
  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const mac = /Macintosh/.test(userAgent);
  const windows = /Windows/.test(userAgent);
  const command = windows ? guide.windowsCommand : `curl -fsSL ${guide.scriptUrl} | ${guide.shell.split('/').pop()}`;
  return (
    <div className={styles.stack}>
      <div className={styles.actions}>
        {mac && (
          <Button
            size="sm"
            variant="primary"
            onClick={() => void setUpBackend(backend.id, guide.cli)}
            disabled={settingUp !== null}
          >
            {inProgress ? t('settingUp') : error ? t('retry') : t('setUp', { backend: guide.cli })}
          </Button>
        )}
        <Button
          size="sm"
          variant={mac ? 'link' : 'secondary'}
          onClick={() => void settingsApi.openUrl(guide.docsUrl).catch(reportError)}
        >
          <Icon name="book" />
          {t('officialSteps', { publisher: guide.publisher })}
        </Button>
      </div>
      {inProgress && <p role="status">{t('installing', { cli: guide.cli })}</p>}
      {error && <p role="alert">{error}</p>}
      {command && (
        <details open={!mac}>
          <summary>{t('manualSummary', { cli: guide.cli })}</summary>
          <CommandLine command={command} label={t(windows ? 'windowsCommand' : 'commandLabel')} />
        </details>
      )}
      <p>{t('afterInstall')}</p>
    </div>
  );
}
