import type { Messages } from '@/shared/i18n';
import type { ja } from './ja';

export const zhHant: Messages<typeof ja> = {
  title: '黑板',
  description: '每次都會交給 #{name} 全體成員的共用筆記。可以寫下目前的目標和已經決定的事。',
  gauge: '黑板的量',
  gaugeNote: '寫滿後，會從最早的一行開始擦掉。',
  loading: '正在載入黑板…',
  loadFailed: '無法載入黑板。',
  emptyTitle: '黑板上還沒有內容',
  emptyBody: '代理人會把討論中決定的事記在這裡。你也可以自己補充。',
  linesLabel: '黑板上的內容',
  authorYou: '你',
  authorUnknown: '已不在的代理人',
  authorDeleted: '{name}（已刪除）',
  editLine: '編輯',
  deleteLine: '擦掉',
  editTitle: '編輯這一行',
  addLabel: '補充一行',
  addPlaceholder: '例：週五前交出統計結果',
  addSubmit: '寫上',
  deleteTitle: '要從黑板上擦掉這一行嗎？',
  deleteMessage: '之後不會再交給成員，且無法復原。',
  deleteConfirm: '擦掉',
  deleted: '已從黑板上擦掉',
};
