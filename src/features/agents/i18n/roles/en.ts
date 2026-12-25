import type { Messages } from '@/shared/i18n';
import type { ja } from './ja';

export const en: Messages<typeof ja> = {
  noRole: 'No role',
  dropHere: 'Drag here to change the role',
  moveHint: '(Alt+↑ / Alt+↓ changes the role)',
  oldSwitches: 'Old settings',
  oldSwitchesHint:
    'Still uses the settings from before roles. May reply even when not mentioned. Drag here again to reply only when mentioned',
  rolesOf: 'Roles in #{channel}',
};
