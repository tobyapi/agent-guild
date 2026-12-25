import type { Messages } from '@/shared/i18n';
import type { ja } from './ja';

export const zhHant: Messages<typeof ja> = {
  noRole: '無角色',
  dropHere: '拖到這裡以變更角色',
  moveHint: '（按 Alt+↑ / Alt+↓ 變更角色）',
  oldSwitches: '舊設定',
  oldSwitchesHint: '仍沿用劃分角色之前的設定，未被點名時也可能回覆。再次拖到這裡後，只在被點名時回覆',
  rolesOf: '#{channel} 中的角色',
};
