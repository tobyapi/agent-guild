import { useMemo } from 'react';
import { useAllAgents } from '@/features/agents';
import { useProfile } from '@/features/profile';
import type { Agent, Profile } from '@/shared/types/domain';
import { createAuthorResolver } from '../model/authors';
import type { AuthorView } from '../model/authors';

function sameAppearance(a: Profile, b: Profile): boolean {
  if (a.name !== b.name || a.color !== b.color) return false;
  return a.avatar === b.avatar;
}

function sameAgent(a: Agent, b: Agent): boolean {
  if (a === b) return true;
  if (a.id !== b.id || !sameAppearance(a, b)) return false;
  if (a.deletedAt !== null || b.deletedAt !== null) return a.deletedAt !== null && b.deletedAt !== null;
  return a.frame === b.frame && a.tags[0] === b.tags[0] && a.backend === b.backend;
}

// 直近の表示だけをフックごとに覚える。画像を含む照合は発言ごとではなく、取得時に人数分だけ。
function createSelector() {
  let last: { agents: Map<string, Agent>; me: Profile; resolve: ReturnType<typeof createAuthorResolver> } | undefined;
  return (agents: Agent[], me: Profile) => {
    const prev = last;
    if (
      prev &&
      sameAppearance(prev.me, me) &&
      prev.me.frame === me.frame &&
      prev.agents.size === agents.length &&
      agents.every((agent) => {
        const before = prev.agents.get(agent.id);
        return before && sameAgent(before, agent);
      })
    ) {
      return prev.resolve;
    }
    const resolve = createAuthorResolver(agents, me);
    last = { agents: new Map(agents.map((agent) => [agent.id, agent])), me, resolve };
    return resolve;
  };
}

/** 発言者 ID → 表示（削除済みのエージェントも名前で出す） */
export function useAuthorResolver(): (authorId: string) => AuthorView {
  const agents = useAllAgents();
  const me = useProfile();
  const select = useMemo(() => createSelector(), []);
  return useMemo(() => select(agents, me), [select, agents, me]);
}

/** システム発言で強調する名前（削除済みも含むエージェントと自分） */
export function useKnownNames(): string[] {
  const agents = useAllAgents();
  const me = useProfile();
  return useMemo(() => [...agents.map((agent) => agent.name), me.name], [agents, me.name]);
}
