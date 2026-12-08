import { invoke } from '@/shared/api';

export const channelsApi = {
  privateSearchPanel: (agentId: string, channelId: string, open: boolean) =>
    invoke('private_search_panel', { agentId, channelId, open }),
  statistics: (channelId: string) => invoke('get_channel_statistics', { channelId }),
  create: (name: string, topic: string, icon: string, memberIds: string[]) =>
    invoke('create_channel', { name, topic, icon, memberIds }),
  update: (id: string, name: string, topic: string, icon: string) =>
    invoke('update_channel', { id, name, topic, icon }),
  remove: (id: string) => invoke('delete_channel', { id }),
  addMember: (channelId: string, memberId: string) => invoke('add_channel_member', { channelId, memberId }),
  removeMember: (channelId: string, memberId: string) => invoke('remove_channel_member', { channelId, memberId }),
  stop: (channelId: string) => invoke('stop_channel', { channelId }),
};
