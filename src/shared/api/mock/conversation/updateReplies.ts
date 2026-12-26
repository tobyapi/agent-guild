// モックの更新ボタンつきの返答: 人間の発言に「更新ボタン」とあれば、合図の a2ui ブロックを付けて返す（docs/design.md §7.2）。
import { HUMAN_ID } from '@/shared/types/domain';
import type { Message } from '@/shared/types/domain';

export const asksForUpdateButton = (trigger: Message | undefined): boolean =>
  trigger?.authorId === HUMAN_ID && trigger.content.includes('更新ボタン');

export function updateReply(): string {
  const surface = {
    version: '1.0',
    createSurface: {
      surfaceId: 'u',
      catalogId: 'agent-guild',
      components: [{ id: 'root', component: 'claude-update' }],
    },
  };
  return [
    'Claude Code が古いので、更新すると新しいモデルを選べます。',
    '',
    '```a2ui',
    JSON.stringify(surface),
    '```',
  ].join('\n');
}
