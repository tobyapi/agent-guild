import type { Messages } from '@/shared/i18n';
import type { ja } from './ja';

export const zhHans: Messages<typeof ja> = {
  noRole: '无角色',
  dropHere: '拖到这里以更改角色',
  moveHint: '（按 Alt+↑ / Alt+↓ 更改角色）',
  oldSwitches: '旧设置',
  oldSwitchesHint: '仍沿用划分角色之前的设置，未被点名时也可能回复。再次拖到这里后，只在被点名时回复',
  rolesOf: '#{channel} 中的角色',
};
