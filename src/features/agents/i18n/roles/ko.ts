import type { Messages } from '@/shared/i18n';
import type { ja } from './ja';

export const ko: Messages<typeof ja> = {
  noRole: '역할 없음',
  dropHere: '여기로 끌어 놓아 역할 변경',
  moveHint: '(Alt+↑ / Alt+↓ 로 역할 변경)',
  rolesOf: '#{channel} 에서의 역할',
};
