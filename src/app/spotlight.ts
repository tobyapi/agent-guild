// 発言者スポットライト連動の進め方（純粋な関数）: 待機 → 思案 → 実作業 → 完了の余韻 → 待機。
// 映すのは、開いているチャンネルでいちばん最近動きはじめたエージェント。ちらつかせないために、
// 一度映したら短いあいだは替えず、余韻の途中ではほかの仲間へ切り替えない。
import { activityPhase, PHASE_EXPRESSION } from '@/shared/lib/emote';
import type { AgentActivity, ExpressionSlot } from '@/shared/types/domain';

export type SpotlightPhase = 'thinking' | 'working' | 'afterglow';

/** 映している仲間 */
export interface SpotlightView {
  agentId: string;
  phase: SpotlightPhase;
  /** 見せる表情（null は通常の顔） */
  expression: ExpressionSlot | null;
}

export interface SpotlightState {
  /** 映している仲間（null は待機 = いつものマスコット） */
  view: SpotlightView | null;
  /** いまの表示に替えた時刻（ミリ秒） */
  since: number;
}

export interface SpotlightInput {
  /** 開いているチャンネルで動いているエージェント（動きはじめた順） */
  activities: readonly Pick<AgentActivity, 'agentId' | 'detail'>[];
  /** いまの時刻（ミリ秒） */
  now: number;
  /** 完了の余韻を見せるか（表現の豊かさが静寂なら見せない）。既定は見せる */
  afterglow?: boolean;
  /** 余韻で見せる表情（その動作で発言した気分から決める。null は通常の顔）。渡さなければ喜び */
  afterglowOf?: (agentId: string) => ExpressionSlot | null;
}

export interface SpotlightStep {
  state: SpotlightState;
  /** この時刻にもう一度確かめる（見送った切り替え・余韻の終わり）。なければ null */
  wakeAt: number | null;
}

export const SPOTLIGHT_IDLE: SpotlightState = { view: null, since: Number.NEGATIVE_INFINITY };
/** 映す相手・段階を替えてから、次に替えるまでの最短の間（道具を使うたびに顔がせわしなく替わらないように） */
export const MIN_DWELL_MS = 1500;
/** 完了の余韻を見せる時間 */
export const AFTERGLOW_MS = 3000;

/** いま映したい相手: いちばん最近動きはじめたエージェント（いなければ null） */
function wantedView(activities: SpotlightInput['activities']): SpotlightView | null {
  const latest = activities[activities.length - 1];
  if (!latest) return null;
  const phase = activityPhase(latest.detail);
  return { agentId: latest.agentId, phase, expression: PHASE_EXPRESSION[phase] };
}

function sameView(a: SpotlightView | null, b: SpotlightView | null): boolean {
  return a?.agentId === b?.agentId && a?.phase === b?.phase;
}

function settle(view: SpotlightView | null, now: number): SpotlightStep {
  return { state: { view, since: now }, wakeAt: null };
}

/** 映していた仲間が動作を終えたとき: 余韻へ（余韻を見せないなら、次に映したい相手へ） */
function finish(view: SpotlightView, input: SpotlightInput): SpotlightStep {
  const { now, afterglowOf } = input;
  if (input.afterglow === false) return settle(wantedView(input.activities), now);
  const expression = afterglowOf ? afterglowOf(view.agentId) : 'joy';
  return {
    state: { view: { agentId: view.agentId, phase: 'afterglow', expression }, since: now },
    wakeAt: now + AFTERGLOW_MS,
  };
}

/** いまの状態と動いているエージェントから、次の状態を決める */
export function stepSpotlight(state: SpotlightState, input: SpotlightInput): SpotlightStep {
  const { view, since } = state;
  const { activities, now } = input;
  if (view?.phase === 'afterglow') {
    const end = since + AFTERGLOW_MS;
    return now < end ? { state, wakeAt: end } : settle(wantedView(activities), now);
  }
  if (view && !activities.some((activity) => activity.agentId === view.agentId)) return finish(view, input);
  const wanted = wantedView(activities);
  if (sameView(view, wanted)) return { state, wakeAt: null };
  // 待機からはすぐに映す。映している最中は、十分に見せてから替える
  const ready = since + MIN_DWELL_MS;
  return view && now < ready ? { state, wakeAt: ready } : settle(wanted, now);
}
