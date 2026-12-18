import type { Messages } from '@/shared/i18n';
import type { ja } from './ja';

export const zhHans: Messages<typeof ja> = {
  title: '黑板',
  description: '每次都会交给 #{name} 全体成员的共享笔记。可以写下当前的目标和已经决定的事。',
  gauge: '黑板的量',
  gaugeNote: '写满后，会从最早的一行开始擦掉。',
  loading: '正在加载黑板…',
  loadFailed: '无法加载黑板。',
  emptyTitle: '黑板上还没有内容',
  emptyBody: '智能体会把讨论中决定的事记在这里。你也可以自己补充。',
  linesLabel: '黑板上的内容',
  authorYou: '你',
  authorUnknown: '已不在的智能体',
  authorDeleted: '{name}（已删除）',
  editLine: '编辑',
  deleteLine: '擦掉',
  editTitle: '编辑这一行',
  addLabel: '补充一行',
  addPlaceholder: '例：周五前交出统计结果',
  addSubmit: '写上',
  deleteTitle: '要从黑板上擦掉这一行吗？',
  deleteMessage: '之后不会再交给成员，且无法恢复。',
  deleteConfirm: '擦掉',
  deleted: '已从黑板上擦掉',
};
