import type { Messages } from '@/shared/i18n';
import type { ja } from './ja';

export const ko: Messages<typeof ja> = {
  noRole: '역할 없음',
  dropHere: '여기로 끌어 놓아 역할 변경',
  moveHint: '(Alt+↑ / Alt+↓ 로 역할 변경)',
  oldSwitches: '이전 설정',
  oldSwitchesHint:
    '역할을 나누기 전의 설정 그대로입니다. 이름을 부르지 않아도 답할 수 있습니다. 여기로 다시 끌어 놓으면 이름을 부를 때만 답합니다',
  rolesOf: '#{channel} 에서의 역할',
};
