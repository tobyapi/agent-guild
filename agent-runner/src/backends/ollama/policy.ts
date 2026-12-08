import { selectedSearch } from '../api/search-provider.ts';
import type { PermissionRule } from '../../protocol.ts';
import { BackendError, brokenRule, type RunRequest } from '../types.ts';
import { t } from './texts/index.ts';

export const permissionRules = (): PermissionRule[] => [
  { when: 'writeAnywhere', requires: ['writeFiles'] },
  process.platform === 'darwin'
    ? { when: 'readAnywhere', requires: ['readFiles'] }
    : { when: 'runCommands', requires: ['readFiles'] },
];

export function validatePermissions(request: RunRequest): void {
  if (
    (request.permissions.webSearch && !selectedSearch(request)) ||
    (process.platform !== 'darwin' && (request.permissions.webFetch || request.permissions.readAnywhere)) ||
    brokenRule(permissionRules(), request.permissions)
  )
    throw new BackendError('unsupported_permission', t('permissions'));
}
