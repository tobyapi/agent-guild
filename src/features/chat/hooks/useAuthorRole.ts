import { useCallback, useMemo } from 'react';
import { useActiveAgents, useTemplates } from '@/features/agents';
import { roleNameIn } from '@/shared/lib/channelRoles';
import type { Channel, RoleName } from '@/shared/types/domain';

/**
 * 発言者 ID → そのチャンネルでの今の役割（見出しの札）。過去の発言も今の役割で出す。
 * 人間・削除済み・不明・役割なしは null（札を出さない）
 */
export function useAuthorRole({ roles }: Pick<Channel, 'roles'>): (authorId: string) => RoleName | null {
  const agents = useActiveAgents();
  const templates = useTemplates();
  const byId = useMemo(() => new Map(agents.map((agent) => [agent.id, agent])), [agents]);
  return useCallback(
    (authorId) => {
      const agent = byId.get(authorId);
      return agent ? roleNameIn({ roles }, agent, templates) : null;
    },
    [byId, roles, templates],
  );
}
