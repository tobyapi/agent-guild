import type { Messages } from '@/shared/i18n';
import type { ja } from './ja';

export const en: Messages<typeof ja> = {
  title: 'Blackboard',
  description:
    'Shared notes that every member of #{name} receives each time. Keep the current goal and decisions here.',
  gauge: 'Blackboard space',
  gaugeNote: 'When it fills up, the oldest lines are removed.',
  loading: 'Loading the blackboard…',
  loadFailed: 'Could not load the blackboard.',
  emptyTitle: 'Nothing on the blackboard yet',
  emptyBody: 'Agents note down what gets decided as they talk. You can add lines too.',
  linesLabel: 'Blackboard lines',
  authorYou: 'You',
  authorUnknown: 'An agent no longer here',
  authorDeleted: '{name} (deleted)',
  editLine: 'Edit',
  deleteLine: 'Erase',
  editTitle: 'Edit line',
  addLabel: 'Add a line',
  addPlaceholder: 'e.g. Deliver the summary by Friday',
  addSubmit: 'Write',
  deleteTitle: 'Erase this line from the blackboard?',
  deleteMessage: 'Members will no longer receive it. This cannot be undone.',
  deleteConfirm: 'Erase',
  deleted: 'Erased from the blackboard',
};
