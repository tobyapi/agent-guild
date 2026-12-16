import { useBackend } from '@/features/runtime';
import {
  missingRequiredPermissions,
  modelPermissions,
  unrestrictedPermissions,
  unusablePermissions,
  windowsBashOption,
} from '@/shared/lib/permissionPolicy';
import { Button, Icon, SwitchField } from '@/shared/ui';
import type { PermissionKey, Permissions } from '@/shared/types/domain';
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
  onReset: () => void;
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
  onReset,
  error,
}: PermissionFieldsProps) {
  const backend = useBackend(backendId);
  const usable = modelPermissions(permissions, backend, model, options, legacy, explicitPermissions);
  const unusable = unusablePermissions(permissions, backend, model, options, legacy);
  const unrestricted = unrestrictedPermissions(permissions, backend, legacy ? usable : undefined);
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
                hint={status}
                checked={permissions[key]}
                onChange={(checked) => onChange(key, checked)}
              />
            </li>
          );
        })}
      </ul>
      <Button size="sm" onClick={onReset}>
        {tBrain('resetPermissions')}
      </Button>
    </EditorSection>
  );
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
