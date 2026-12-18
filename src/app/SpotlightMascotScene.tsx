// 発言者スポットライト連動のマスコット: 開いているチャンネルで動いている仲間を、表情つきでマスコットの位置に映す。
// 待機中（だれも動いていない・余韻が終わった）は、いつものマスコットのまま。
import type { ComponentProps } from 'react';
import { useActiveAgents, useAgentExpression } from '@/features/agents';
import { MascotScene } from '@/features/settings';
import { avatarFallback, isImageAvatar } from '@/shared/lib/avatar';
import { EXPRESSION_BADGE } from '@/shared/lib/emote';
import type { AgentActivity, ExpressionSlot } from '@/shared/types/domain';
import type { SpotlightView } from './spotlight';
import { useSpotlight } from './useSpotlight';

export type MascotSceneProps = Omit<ComponentProps<typeof MascotScene>, 'spotlight' | 'dragHandlers'>;

interface Props {
  channelId: string;
  /** そのチャンネルの動作（動きはじめた順） */
  activities: readonly AgentActivity[];
  /** いつものマスコットの場面（待機中はこのまま見せる。calm なら静寂） */
  scene: MascotSceneProps;
}

interface Face {
  avatar: string;
  /** 表情の絵がないときに重ねる印 */
  badge?: string;
}

/** 表情の絵があればそれを（アバターとして表示できない絵は、ないものとして扱う）、なければ通常のアバターに印を重ねる */
function faceOf(avatar: string, slot: ExpressionSlot | null, image: string | undefined): Face {
  if (slot === null) return { avatar };
  return image && isImageAvatar(image) ? { avatar: image } : { avatar, badge: EXPRESSION_BADGE[slot] };
}

/** 映す仲間の顔。静寂では通常の顔のまま */
function useSpotlightFace(view: SpotlightView | null, quiet: boolean): Face | null {
  const agents = useActiveAgents();
  const agent = view ? agents.find(({ id }) => id === view.agentId) : undefined;
  const slot = agent && !quiet ? (view?.expression ?? null) : null;
  const image = useAgentExpression(agent?.id ?? null, slot);
  if (!agent) return null;
  return faceOf(agent.avatar || avatarFallback(agent.name), slot, image);
}

/**
 * 動きを使わない場面（scene.calm。表現の豊かさが静寂）では、表情・印・現れる動き・完了の余韻を使わず、
 * 動いている仲間の通常の顔だけを映す
 */
export function SpotlightMascotScene({ channelId, activities, scene }: Props) {
  const quiet = scene.calm === true;
  const view = useSpotlight(channelId, activities, !quiet);
  const face = useSpotlightFace(view, quiet);
  if (!view || !face) return <MascotScene {...scene} spotlight={{ phase: 'idle' }} />;
  return (
    <MascotScene
      {...scene}
      avatar={face.avatar}
      fullBody={false}
      spotlight={{ phase: view.phase, badge: face.badge }}
    />
  );
}
