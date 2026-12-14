import { selectedSearch } from '../api/search-provider.ts';
import { BackendError, type RunRequest } from '../types.ts';
import { t } from './texts/index.ts';

export function validatePermissions(request: RunRequest): void {
  if (
    (request.permissions.webSearch && !selectedSearch(request)) ||
    (process.platform !== 'darwin' && request.permissions.webFetch) ||
    request.permissions.runCommands ||
    request.permissions.writeAnywhere ||
    request.permissions.readAnywhere ||
    (process.platform === 'darwin' && (request.permissions.readFiles || request.permissions.writeFiles))
  )
    throw new BackendError('unsupported_permission', t('permissions'));
}
