// エージェントの作成・更新・削除（論理削除）・自発活動・作業フォルダ。
import { defaultChannelRole } from '@/shared/lib/channelRoles';
import { permissionRole } from '@/shared/lib/permissionPolicy';
import { PERMISSION_ORDER } from '@/shared/lib/permissions';
import { addRoleSkills } from '../defaultSkills';
import type { Agent, Channel } from '@/shared/types/domain';
import { emitStateChanged, fail, requireAgent } from '../runtime';
import type { MockCore } from '../runtime';
import { validateAgentInput } from './agentInput';
import type { HandlerGroup } from './types';

type AgentCommands =
  'create_agent' | 'update_agent' | 'delete_agent' | 'run_autonomous' | 'open_agent_workspace' | 'private_search_panel';

/** 自発活動の投稿先: 指定のチャンネル（メンバーなら）→ 参加している最初のチャンネル（design.md §10） */
function autonomyChannel(core: MockCore, agent: Agent): Channel | undefined {
  const joined = core.state.channels.filter((channel) => channel.memberIds.includes(agent.id));
  return joined.find((channel) => channel.id === agent.autonomyChannelId) ?? joined[0];
}

export const agentHandlers: HandlerGroup<AgentCommands> = {
  create_agent({ input }, runtime) {
    const agent: Agent = {
      ...validateAgentInput(runtime, input, null),
      id: runtime.env.newId(),
      lastAutonomousAt: null,
      createdAt: runtime.env.now(),
      deletedAt: null,
    };
    runtime.state.agents.push(agent);
    addRoleSkills(runtime, agent);
    // 招待のしくみはない: 新しいエージェントは全チャンネルのメンバー（「参加しました」は出さない）
    for (const channel of runtime.state.channels) {
      if (!channel.memberIds.includes(agent.id)) channel.memberIds.push(agent.id);
      channel.roles.push(defaultChannelRole(runtime.state.templates, agent));
    }
    emitStateChanged(runtime);
    return agent;
  },

  update_agent({ id, input }, runtime) {
    const agent = requireAgent(runtime, id);
    const oldRole = permissionRole(runtime.state.templates, agent.tags);
    const next = validateAgentInput(runtime, input, id);
    const explicitPermissions = next.explicitPermissions ?? agent.explicitPermissions;
    if (agent.legacyPermissions) {
      agent.legacyPermissions =
        agent.backend === next.backend &&
        !explicitPermissions?.length &&
        PERMISSION_ORDER.every((key) => agent.permissions[key] === next.permissions[key]);
    }
    Object.assign(agent, next, { explicitPermissions });
    if (oldRole !== permissionRole(runtime.state.templates, agent.tags)) addRoleSkills(runtime, agent);
    emitStateChanged(runtime);
    return agent;
  },

  delete_agent({ id }, runtime) {
    const agent = requireAgent(runtime, id);
    runtime.conversation.dropAgent(id);
    agent.deletedAt = runtime.env.now();
    runtime.state.skills = runtime.state.skills.filter((skill) => skill.agentId !== id);
    for (const channel of runtime.state.channels) {
      channel.memberIds = channel.memberIds.filter((memberId) => memberId !== id);
      channel.roles = channel.roles.filter((row) => row.agentId !== id);
    }
    emitStateChanged(runtime);
    return null;
  },

  run_autonomous({ agentId }, runtime) {
    const agent = requireAgent(runtime, agentId);
    const channel =
      autonomyChannel(runtime, agent) ?? fail('validation', `${agent.name} はどのチャンネルにも参加していません`);
    agent.lastAutonomousAt = runtime.env.now();
    runtime.conversation.queueAutonomous(agent.id, channel.id);
    return null;
  },

  private_search_panel() {
    return fail('unavailable', 'Private Google search requires the macOS desktop app');
  },

  open_agent_workspace({ agentId }, runtime) {
    requireAgent(runtime, agentId);
    return null;
  },
};
