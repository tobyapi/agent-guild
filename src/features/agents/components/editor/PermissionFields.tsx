import { useBackend } from '@/features/runtime';
import {
  hasBashConsent,
  missingRequiredPermissions,
  modelPermissions,
  unrestrictedPermissions,
  unusablePermissions,
  windowsBashOption,
} from '@/shared/lib/permissionPolicy';
import { Button, Icon, SwitchField } from '@/shared/ui';
import type { BackendInfo, PermissionKey, Permissions } from '@/shared/types/domain';
import { tBrain } from '../../i18n/brain';
import { PERMISSION_ORDER, permissionText } from '../../model/permissions';
import { EditorSection } from './EditorSection';
import styles from './PermissionFields.module.css';

interface PermissionFieldsProps {
  backendId: string;
  model: string;
  options: Readonly<Record<string, unknown>>;
  permissions: Permissions;
  legacy: boolean;
  explicitPermissions: readonly PermissionKey[];
  onChange: (key: PermissionKey, value: boolean) => void;
  /** バックエンド固有設定の1項目を変える（Windows の Bash の同意） */
  onOption: (key: string, value: boolean) => void;
  /** 役割の初期値に戻す（作成中だけ。編集では役割が決まらないので渡さない） */
  onReset?: () => void;
  error?: string;
}

export function PermissionFields({
  backendId,
  model,
  options,
  permissions,
  legacy,
  explicitPermissions,
  onChange,
  onOption,
  onReset,
  error,
}: PermissionFieldsProps) {
  const backend = useBackend(backendId);
  const usable = modelPermissions(permissions, backend, model, options, legacy, explicitPermissions);
  const unusable = unusablePermissions(permissions, backend, model, options, legacy);
  const unrestricted = unrestrictedPermissions(permissions, backend, usable, legacy);
  const blocked = missingRequiredPermissions(permissions, backend, model, options, explicitPermissions);
  const bash = windowsBashOption(backend);
  return (
    <EditorSection title={tBrain('permissionsSection')}>
      <p className={styles.description}>{tBrain('permissionSwitches')}</p>
      {bash && options[bash.key] === true && (
        <p className={styles.notice} role="alert">
          <Icon name="alert" className={styles.warningIcon} />
          {bash.description}
        </p>
      )}
      {blocked.length > 0 && backend && (
        <p className={styles.notice} role="note">
          <Icon name="alert" className={styles.warningIcon} />
          {tBrain('permissionsPreventRun', { backend: backend.label })}
        </p>
      )}
      {!backend && <p className={styles.description}>{tBrain('noBackendYet')}</p>}
      {(!usable.readFiles || !usable.writeFiles) && <p className={styles.description}>{tBrain('permissionMemory')}</p>}
      {usable.writeAnywhere && backend && (
        <p className={styles.notice} role="note">
          <Icon name="alert" className={styles.warningIcon} />
          {tBrain('writeAnywhereNotice')}
        </p>
      )}
      {error && (
        <p className={styles.notice} role="alert">
          {error}
        </p>
      )}
      <ul className={styles.list} aria-label={tBrain('permissionsSection')}>
        {PERMISSION_ORDER.map((key) => {
          const reason = unusable.find((item) => item.key === key)?.reason;
          const status = backend
            ? permissionStatus(backend.label, permissions[key], usable[key], reason, {
                denied: blocked.includes(key),
                blocked: blocked.length > 0,
                unrestricted: unrestricted.includes(key),
              })
            : undefined;
          return (
            <li key={key} className={styles.grant}>
              <SwitchField
                label={permissionText(key).label}
                hint={consentPending(backend, key, permissions, options) ? tBrain('bashConsentNeeded') : status}
                checked={permissions[key]}
                onChange={(checked) => onChange(key, checked)}
              />
              {key === 'runCommands' && permissions.runCommands && (
                <BashConsentField backend={backend} options={options} onOption={onOption} />
              )}
            </li>
          );
        })}
      </ul>
      {onReset && (
        <Button size="sm" onClick={onReset}>
          {tBrain('resetPermissions')}
        </Button>
      )}
    </EditorSection>
  );
}

/** Windows の Claude の、隔離なしの Bash への同意（「コマンドを実行」のすぐ下）。同意したら警告は欄の上に出す */
function BashConsentField({
  backend,
  options,
  onOption,
}: Pick<PermissionFieldsProps, 'options' | 'onOption'> & { backend: BackendInfo | undefined }) {
  const bash = windowsBashOption(backend);
  if (!bash) return null;
  const granted = options[bash.key] === true;
  return (
    <div className={styles.consent}>
      <SwitchField
        label={bash.label}
        hint={granted ? undefined : bash.description}
        checked={granted}
        onChange={(checked) => onOption(bash.key, checked)}
      />
    </div>
  );
}

/** コマンド実行を許していて、Windows の Bash の同意だけがまだのとき（すぐ下の同意のスイッチへ案内する） */
function consentPending(
  backend: BackendInfo | undefined,
  key: PermissionKey,
  permissions: Permissions,
  options: Readonly<Record<string, unknown>>,
): boolean {
  if (key !== 'runCommands' || !permissions.runCommands || !backend || !windowsBashOption(backend)) return false;
  return !hasBashConsent(backend, options);
}

function permissionStatus(
  backend: string,
  granted: boolean,
  usable: boolean,
  reason: string | undefined,
  status: { denied: boolean; blocked: boolean; unrestricted: boolean },
): string {
  if (status.denied && !granted) return tBrain('permissionDeniedByBackend', { backend });
  if (status.denied && reason) return reason;
  if (status.blocked) return tBrain('permissionRunBlocked');
  if (status.unrestricted) return tBrain('unrestricted', { backend });
  return reason ?? tBrain(usable ? 'allowed' : 'notGranted');
}
