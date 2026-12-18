// プロンプトの容量ゲージ（measure_agent_prompt の結果）の見せ方と、量り直すかどうかの判断。純粋な関数。
import type { AgentInput, PromptGauge } from '@/shared/types/domain';

/** この割合から「上限が近い」と知らせる */
export const GAUGE_WARNING_RATIO = 0.8;
/** 入力が止まってから量るまでの待ち時間（ミリ秒） */
export const GAUGE_DELAY_MS = 400;

export type GaugeState = 'ok' | 'warning' | 'over';

export interface GaugeView {
  state: GaugeState;
  /** 人格と文体を除いた量（役割と共通の指示） */
  other: number;
  /** 帯の幅（%）。2つを合わせても 100 を超えない */
  otherPercent: number;
  personaPercent: number;
}

/** 量った結果を帯の幅と状態にする。上限を超えたら、全体を帯いっぱいに収めて内訳の比だけを見せる */
export function gaugeView({ used, persona, limit }: PromptGauge): GaugeView {
  const total = Math.max(used, 0);
  const mine = Math.min(Math.max(persona, 0), total);
  const other = total - mine;
  const scale = Math.max(limit, total, 1);
  const state: GaugeState = total > limit ? 'over' : total >= limit * GAUGE_WARNING_RATIO ? 'warning' : 'ok';
  return { state, other, otherPercent: (other / scale) * 100, personaPercent: (mine / scale) * 100 };
}

/**
 * 量り直すかを決める鍵。システムプロンプトに出ないもの（アバター・色・枠・固有の音色・自発活動の設定）は含めず、
 * 変えても量り直さない
 */
export function gaugeKey(input: AgentInput, agentId: string | null): string {
  return JSON.stringify({
    ...input,
    avatar: undefined,
    color: undefined,
    frame: undefined,
    autonomyEnabled: undefined,
    autonomyIntervalMin: undefined,
    autonomyChannelId: undefined,
    autonomyMode: undefined,
    persona: { ...input.persona, motif: undefined },
    agentId,
  });
}

/** 文字数の表示（3桁ごとに区切る。どの言語でも半角） */
export function gaugeNumber(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}
