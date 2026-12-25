// チャンネルの作成・更新・削除とメンバーの出入り。
import { assignedChannelRole, defaultChannelRole, normalizeRoleName } from '@/shared/lib/channelRoles';
import { normalizeChannelIcon } from '@/shared/lib/channelIcon';
import { CHANNEL_NAME_MAX, CHANNEL_TOPIC_MAX, cleanChannelName } from '@/shared/lib/limits';
import { checkText } from '@/shared/lib/validation';
import { HUMAN_ID } from '@/shared/types/domain';
import type { Channel } from '@/shared/types/domain';
import { activeAgents, emitStateChanged, fail, joinChannel, requireAgent, requireChannel } from '../runtime';
import type { HandlerGroup } from './types';

type ChannelCommands =
  | 'create_channel'
  | 'get_channel_statistics'
  | 'update_channel'
  | 'delete_channel'
  | 'add_channel_member'
  | 'remove_channel_member'
  | 'set_channel_role';

/** 名前（先頭の # は除く）・話題・アイコンを検証して整える */
function cleanFields(name: string, topic: string, icon: string): Pick<Channel, 'name' | 'topic' | 'icon'> {
  const cleanName = cleanChannelName(name);
  const nameProblem = checkText(cleanName, { label: 'チャンネル名', required: true, max: CHANNEL_NAME_MAX });
  if (nameProblem !== null) fail('validation', nameProblem, 'name');
  const topicProblem = checkText(topic, { label: '話題', max: CHANNEL_TOPIC_MAX });
  if (topicProblem !== null) fail('validation', topicProblem, 'topic');
  const cleanIcon = normalizeChannelIcon(icon);
  if (cleanIcon === null) fail('validation', 'アイコンは絵文字1つにしてください', 'icon');
  return { name: cleanName, topic: topic.trim(), icon: cleanIcon };
}

export const channelHandlers: HandlerGroup<ChannelCommands> = {
  get_channel_statistics({ channelId }, runtime) {
    requireChannel(runtime, channelId);
    const delegations = runtime.state.delegations.filter((delegation) => delegation.channelId === channelId);
    const subtasks = delegations.flatMap((delegation) => delegation.subtasks);
    return {
      delegation: {
        delegations: delegations.length,
        subtasks: subtasks.length,
        reported: subtasks.filter((task) => task.status === 'done' && task.resultMessageId !== null).length,
        failed: subtasks.filter((task) => task.status === 'failed').length,
        cancelled: subtasks.filter((task) => task.status === 'cancelled').length,
        pending: subtasks.filter((task) => task.status === 'pending' || task.status === 'running').length,
      },
      models: [],
    };
  },

  // 招待のしくみはない: 削除されていない全エージェントが最初からメンバー（memberIds は互換のため受けて無視する）
  create_channel({ name, topic, icon }, runtime) {
    const agents = activeAgents(runtime);
    const agentIds = agents.map((agent) => agent.id);
    const lobby = runtime.state.channels.find((channel) => channel.isLobby);
    const channel: Channel = {
      id: runtime.env.newId(),
      isLobby: false,
      ...cleanFields(name, topic, icon),
      memberIds: [HUMAN_ID, ...agentIds],
      createdAt: runtime.env.now(),
      // 新しいチャンネルの役割は、各メンバーのロビーの行を写す（ロビーに行のない人は本人の既定）
      roles: agents.map((agent) => {
        const row = lobby?.roles.find((candidate) => candidate.agentId === agent.id);
        return row ? { ...row } : defaultChannelRole(runtime.state.templates, agent);
      }),
    };
    runtime.state.channels.push(channel);
    emitStateChanged(runtime);
    return channel;
  },

  // そのチャンネルの役割だけを変える（スイッチは役割の既定。null は役割なし＝全部オフの行）
  set_channel_role({ channelId, agentId, role }, runtime) {
    const channel = requireChannel(runtime, channelId);
    requireAgent(runtime, agentId);
    const name = role === null || role.trim() === '' ? null : normalizeRoleName(role);
    if (role !== null && role.trim() !== '' && name === null) fail('validation', 'その役割はありません');
    const row = assignedChannelRole(runtime.state.templates, agentId, name);
    channel.roles = [...channel.roles.filter((candidate) => candidate.agentId !== agentId), row];
    emitStateChanged(runtime);
    return channel;
  },

  update_channel({ id, name, topic, icon }, runtime) {
    const channel = requireChannel(runtime, id);
    Object.assign(channel, cleanFields(name, topic, icon));
    emitStateChanged(runtime);
    return channel;
  },

  delete_channel({ id }, runtime) {
    requireChannel(runtime, id);
    runtime.conversation.dropChannel(id);
    runtime.state.channels = runtime.state.channels.filter((channel) => channel.id !== id);
    runtime.state.messages = runtime.state.messages.filter((message) => message.channelId !== id);
    emitStateChanged(runtime);
    return null;
  },

  add_channel_member({ channelId, memberId }, runtime) {
    const channel = requireChannel(runtime, channelId);
    const agent = requireAgent(runtime, memberId);
    if (!channel.memberIds.includes(agent.id)) {
      joinChannel(runtime, channel, agent);
      emitStateChanged(runtime);
    }
    return null;
  },

  remove_channel_member({ channelId, memberId }, runtime) {
    const channel = requireChannel(runtime, channelId);
    if (memberId === HUMAN_ID) fail('validation', 'あなた自身はチャンネルから外せません');
    if (!channel.memberIds.includes(memberId)) fail('not_found', 'このチャンネルのメンバーではありません');
    runtime.conversation.dropMember(channelId, memberId);
    channel.memberIds = channel.memberIds.filter((id) => id !== memberId);
    emitStateChanged(runtime);
    return null;
  },
};
