import { useChannelQueue, useQueuesActivity } from '@/features/runtime';
import { channelMark } from '@/shared/lib/channelIcon';
import { Lamp, SideGroup, SideList, SideRow, VisuallyHidden } from '@/shared/ui';
import type { Channel } from '@/shared/types/domain';
import { useActiveChannelId, useChannels } from '../hooks/useChannels';
import { openChannelCreator, selectChannel } from '../store';
import { t } from '../i18n';

export interface ChannelListProps {
  open: boolean;
  onToggle: () => void;
}

/** サイドバーのチャンネルのまとまり（見出しで開閉する。閉じても「＋」で作れる） */
export function ChannelList({ open, onToggle }: ChannelListProps) {
  const channels = useChannels();
  const activeId = useActiveChannelId();
  const activity = useQueuesActivity();
  return (
    <SideGroup
      title={t('channels')}
      open={open}
      onToggle={onToggle}
      activity={activity}
      onAdd={openChannelCreator}
      addLabel={t('createChannel')}
    >
      <SideList emptyText={t('noChannels')} isEmpty={channels.length === 0}>
        {channels.map((channel) => (
          <ChannelRow key={channel.id} channel={channel} current={channel.id === activeId} />
        ))}
      </SideList>
    </SideGroup>
  );
}

/** 右端: 実行中のジョブがあれば灯、待機だけなら灯の輪郭（ActivityState.queues） */
function ChannelRow({ channel, current }: { channel: Channel; current: boolean }) {
  const queue = useChannelQueue(channel.id);
  const running = (queue?.running ?? 0) > 0;
  const waiting = !running && (queue?.pending ?? 0) > 0;
  return (
    <li>
      <SideRow
        leading={<span aria-hidden="true">{channelMark(channel)}</span>}
        label={
          <>
            {channel.name}
            {running && <VisuallyHidden>{t('running')}</VisuallyHidden>}
          </>
        }
        trailing={running || waiting ? <Lamp waiting={waiting} /> : undefined}
        current={current}
        active={running}
        title={channel.topic || undefined}
        onClick={() => selectChannel(channel.id)}
      />
    </li>
  );
}
