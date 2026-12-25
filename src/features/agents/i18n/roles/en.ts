import type { Messages } from '@/shared/i18n';
import type { ja } from './ja';

export const en: Messages<typeof ja> = {
  noRole: 'No role',
  dropHere: 'Drag here to change the role',
  moveHint: '(Alt+↑ / Alt+↓ changes the role)',
  rolesOf: 'Roles in #{channel}',
};
