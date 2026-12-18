// 4層ペルソナの入力の変え方と検証（思考コンパス・呼称・個別の仕事ルール）。純粋な関数。
// 範囲と正規化の正は @/shared/lib/persona（さらにその正は Rust）。
import {
  ADDRESS_KEYS,
  AXIS_KEYS,
  instructionsExcess,
  PERSONA_AXIS_RANGE,
  PERSONA_INSTRUCTIONS_MAX,
  PERSONA_SLOT_MAX,
} from '@/shared/lib/persona';
import type { AddressSlots, MindAxes } from '@/shared/types/domain';
import { tPersona } from '../i18n/persona';
import type { PersonaTextKey } from '../i18n/persona';

export type AxisKey = (typeof AXIS_KEYS)[number];
export type AddressKey = (typeof ADDRESS_KEYS)[number];

/** どの軸も「指定なし」（プロンプトに何も足さない） */
export const NEUTRAL_AXES: Readonly<MindAxes> = { boldness: 0, empathy: 0, divergence: 0 };

/** スライダーの値を軸の範囲（-2〜2 の整数）に収める。数でなければ指定なし */
export function clampAxis(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(Math.round(value), -PERSONA_AXIS_RANGE), PERSONA_AXIS_RANGE);
}

/** 軸のいまの段階を言う文言のキー（0 は「指定なし」、負は M、正は P に段階の数を付ける。例: boldnessM1） */
export function axisStepKey(axis: AxisKey, value: number): PersonaTextKey {
  const step = clampAxis(value);
  if (step === 0) return 'axisUnset';
  const side = step < 0 ? 'M' : 'P';
  const size = Math.abs(step) === 1 ? 1 : 2;
  return `${axis}${side}${size}` as const;
}

export function withAxis(axes: MindAxes, key: AxisKey, value: number): MindAxes {
  return { ...axes, [key]: clampAxis(value) };
}

export function isNeutralAxes(axes: MindAxes): boolean {
  return AXIS_KEYS.every((key) => axes[key] === 0);
}

/** 呼称を入れる。上限の文字数（符号位置で数える）を超えた分は切る（空白の整理は保存のときに行う） */
export function withAddress(address: AddressSlots, key: AddressKey, value: string): AddressSlots {
  return { ...address, [key]: [...value].slice(0, PERSONA_SLOT_MAX).join('') };
}

/** 指定してある呼称（一人称・あなた・仲間・口癖の順。空欄は除く） */
export function filledAddress(address: AddressSlots): string[] {
  return ADDRESS_KEYS.map((key) => address[key].trim()).filter((value) => value !== '');
}

/** 個別の仕事ルールの文字数（保存する形と同じく、前後の空白を除いて符号位置で数える） */
export function instructionsLength(instructions: string): number {
  return [...instructions.trim()].length;
}

/** 個別の仕事ルールの検証（上限を超えていればエラーの文面） */
export function checkInstructions(instructions: string): string | null {
  return instructionsExcess(instructions) > 0
    ? tPersona('instructionsTooLong', { max: PERSONA_INSTRUCTIONS_MAX })
    : null;
}
