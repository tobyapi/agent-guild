import { useAgentExpression, useAllAgents } from '@/features/agents';
import { useChannelActivities, useExpressiveness } from '@/features/runtime';
import type { Agent, Expressiveness } from '@/shared/types/domain';
import { Lamp, VisuallyHidden } from '@/shared/ui';
import { activityPhrase, splitVisible } from '../model/activity';
import { activityExpression, expressionFace } from '../model/expressionFace';
import { tComposer } from '../i18n/composer';
import { FaceAvatar } from './FaceAvatar';
import styles from './ActivityBar.module.css';

/**
 * 動作中表示（入力欄のすぐ上。docs/ui-design.md §5.5）: 「ハル が Web検索中: …」を 1 人 1 行。
 * 灯のあとに、いまの段階（考え中・作業中）の表情の小さなアバターを添える（全体設定「静寂」では添えない）。
 * 誰も動いていなければ何も出さない。読み上げは開始と終了（名前の顔ぶれの変化）だけにする。
 */
export function ActivityBar({ channelId }: { channelId: string }) {
  const activities = useChannelActivities(channelId);
  const agents = useAllAgents();
  const level = useExpressiveness();
  const agentOf = (agentId: string) => agents.find((agent) => agent.id === agentId);
  const nameOf = (agentId: string) => agentOf(agentId)?.name ?? '…';
  const { visible, hidden } = splitVisible(activities);
  const names = activities.map((activity) => nameOf(activity.agentId));
  return (
    <div className={styles.bar}>
      <VisuallyHidden>
        <span aria-live="polite">
          {names.length > 0
            ? tComposer('activityWorking', { names: names.join(tComposer('nameSeparator')), count: names.length })
            : ''}
        </span>
      </VisuallyHidden>
      {visible.map((activity) => {
        const agent = agentOf(activity.agentId);
        return (
          <p key={activity.agentId} className={styles.line} aria-hidden="true">
            <Lamp />
            {agent && agent.deletedAt === null && level !== 'quiet' && (
              <ActivityFace agent={agent} detail={activity.detail} level={level} />
            )}
            <span className={styles.text}>
              <b className={styles.name}>{nameOf(activity.agentId)}</b> {activityPhrase(activity.detail)}
            </span>
          </p>
        );
      })}
      {hidden > 0 && (
        <p className={styles.line} aria-hidden="true">
          {tComposer('activityOthers', { count: hidden })}
        </p>
      )}
    </div>
  );
}

interface ActivityFaceProps {
  agent: Agent;
  detail: string;
  level: Expressiveness;
}

/** いまの段階に合う表情の小さなアバター（表情の絵がなければ通常の顔に印を重ねる。枠は付けない） */
function ActivityFace({ agent, detail, level }: ActivityFaceProps) {
  const slot = activityExpression(detail);
  const image = useAgentExpression(agent.id, slot);
  return (
    <FaceAvatar
      face={expressionFace(agent.avatar, slot, image, level)}
      name={agent.name}
      color={agent.color}
      frame=""
      size="xs"
    />
  );
}
