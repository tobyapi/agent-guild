import { useChannelActivities, useChannelQueue, useExpressiveness } from '@/features/runtime';
import { MascotScene, useAppearanceStore, useMascotAvatar } from '@/features/settings';
import type { Channel } from '@/shared/types/domain';
import { useDocumentTheme } from '@/shared/ui/theme/useDocumentTheme';
import { SpotlightMascotScene } from './SpotlightMascotScene';
import type { MascotSceneProps } from './SpotlightMascotScene';

export function ChannelMascot({ channel }: { channel: Channel }) {
  const enabled = useAppearanceStore((state) => state.mascot.enabled);
  return enabled ? <ChannelMascotScene channel={channel} /> : null;
}

function ChannelMascotScene({ channel }: { channel: Channel }) {
  const { layout, source, spotlight } = useAppearanceStore((state) => state.mascot);
  const scheme = useDocumentTheme();
  const avatar = useMascotAvatar(source);
  const activities = useChannelActivities(channel.id);
  const queue = useChannelQueue(channel.id);
  // 表現の豊かさが静寂なら、マスコットも動かさない
  const calm = useExpressiveness() === 'quiet';
  const scene: MascotSceneProps = {
    avatar,
    fullBody: source.kind === 'preset' && source.fullBody,
    layout,
    scheme,
    running: queue?.running ?? activities.length,
    pending: queue?.pending ?? 0,
    calm,
  };
  if (!spotlight) return <MascotScene {...scene} />;
  // 発言者スポットライト連動: チャンネルが替わったら待機からやり直す（前のチャンネルの仲間を映さない）
  return <SpotlightMascotScene key={channel.id} channelId={channel.id} activities={activities} scene={scene} />;
}
