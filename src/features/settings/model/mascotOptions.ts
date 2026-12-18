// マスコットの設定（保存形式 agent-guild.appearance.v3 の mascot）。表示・絵の元・位置は shared/theme/mascot が読み、
// ここで「発言者スポットライト連動」を足す。この項目がない以前の保存はオフとして読む（保存形式の版は上げない）。
import { DEFAULT_MASCOT_SETTINGS, readMascotSettings } from '@/shared/theme/mascot';
import type { MascotSettings } from '@/shared/theme/mascot';

export interface MascotOptions extends MascotSettings {
  /** 発言者スポットライト連動: 開いているチャンネルで動いているエージェントを、マスコットの位置に映す */
  spotlight: boolean;
}

export const DEFAULT_MASCOT_OPTIONS: MascotOptions = { ...DEFAULT_MASCOT_SETTINGS, spotlight: false };

function readSpotlight(value: unknown): boolean {
  return typeof value === 'object' && value !== null && 'spotlight' in value && value.spotlight === true;
}

/** 保存されていた値を読む（保存がなければ既定そのもの。spotlight は true と書かれているときだけオン） */
export function readMascotOptions(value: unknown): MascotOptions {
  if (value === undefined) return DEFAULT_MASCOT_OPTIONS;
  return { ...readMascotSettings(value), spotlight: readSpotlight(value) };
}
