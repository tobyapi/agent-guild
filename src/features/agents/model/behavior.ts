// 振る舞いの要約（エージェント編集のプレビューに出す中立の線の札。docs/ui-design.md §5.11）。
// 役割のスイッチ（名前なしで返事・相談相手・割り振り）はチャンネルごとの役割で決まり、左のサイドバーで変える。
// 編集画面では扱わないので、ここには出さない。
import type { Agent } from '@/shared/types/domain';
import { tBrain } from '../i18n/brain';

type BehaviorSettings = Pick<Agent, 'autonomyEnabled'>;

/** 当てはまるもの（いまは「自分から動く」だけ）を返す */
export function behaviorSummary(settings: BehaviorSettings): string[] {
  return settings.autonomyEnabled ? [tBrain('summaryAutonomy')] : [];
}
