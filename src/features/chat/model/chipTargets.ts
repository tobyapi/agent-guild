// メンションのチップにする相手と色（accent）の決め方。
import { HUMAN_ACCENT } from '@/features/agents';
import { roleNameIn, templateOfRole } from '@/shared/lib/channelRoles';
import { normalizeName } from '@/shared/lib/names';
import { HUMAN_ID } from '@/shared/types/domain';
import type { Agent, AgentTemplate, Channel, Profile } from '@/shared/types/domain';
import type { ChipTarget } from './markdown';

/**
 * エージェントはそのチャンネルでの役割の色（役割の札と同じ役割表の accent。役割なしは中立）、自分宛ては人間の色、
 * 削除済みの相手は既定の色（同じ名前の現役か人間がいればそちらを優先して、削除済みはチップにしない）
 */
export function mentionChipTargets(
  agents: readonly Agent[],
  templates: readonly AgentTemplate[],
  channel: Pick<Channel, 'roles'>,
  me: Pick<Profile, 'name'>,
): ChipTarget[] {
  const accentOf = (agent: Agent) => {
    const role = roleNameIn(channel, agent, templates);
    return role === null ? null : (templateOfRole(templates, role)?.accent ?? null);
  };
  const active = agents.filter((agent) => agent.deletedAt === null);
  const activeNames = new Set([...active.map((agent) => normalizeName(agent.name)), normalizeName(me.name)]);
  const deleted = agents.filter((agent) => agent.deletedAt !== null && !activeNames.has(normalizeName(agent.name)));
  return [
    ...active.map((agent): ChipTarget => ({
      id: agent.id,
      name: agent.name,
      kind: 'agent',
      accent: accentOf(agent),
    })),
    { id: HUMAN_ID, name: me.name, kind: 'human', accent: HUMAN_ACCENT },
    ...deleted.map((agent): ChipTarget => ({ id: agent.id, name: agent.name, kind: 'deleted', accent: null })),
  ];
}
