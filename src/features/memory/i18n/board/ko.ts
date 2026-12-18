import type { Messages } from '@/shared/i18n';
import type { ja } from './ja';

export const ko: Messages<typeof ja> = {
  title: '칠판',
  description: '#{name}의 멤버 모두에게 매번 전달하는 공유 메모입니다. 지금의 목표나 정한 내용을 적어 둘 수 있습니다.',
  gauge: '칠판의 양',
  gaugeNote: '가득 차면 오래된 줄부터 지워집니다.',
  loading: '칠판을 불러오는 중…',
  loadFailed: '칠판을 불러오지 못했습니다.',
  emptyTitle: '칠판에 아직 아무것도 없습니다',
  emptyBody: '에이전트가 이야기하면서 정한 내용을 적어 둡니다. 직접 덧붙일 수도 있습니다.',
  linesLabel: '칠판의 줄',
  authorYou: '나',
  authorUnknown: '지금은 없는 에이전트',
  authorDeleted: '{name}(삭제됨)',
  editLine: '편집',
  deleteLine: '지우기',
  editTitle: '줄 편집',
  addLabel: '덧붙이기',
  addPlaceholder: '예: 금요일까지 집계 내기',
  addSubmit: '쓰기',
  deleteTitle: '이 줄을 칠판에서 지우시겠습니까?',
  deleteMessage: '멤버에게 더 이상 전달되지 않으며 되돌릴 수 없습니다.',
  deleteConfirm: '지우기',
  deleted: '칠판에서 지웠습니다',
};
