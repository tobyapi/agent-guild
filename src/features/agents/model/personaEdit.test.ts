import { describe, expect, it } from 'vitest';
import { defaultPersona, PERSONA_INSTRUCTIONS_MAX, PERSONA_SLOT_MAX } from '@/shared/lib/persona';
import {
  axisStepKey,
  checkInstructions,
  clampAxis,
  filledAddress,
  instructionsLength,
  isNeutralAxes,
  NEUTRAL_AXES,
  withAddress,
  withAxis,
} from './personaEdit';

const { axes, address } = defaultPersona();

describe('思考コンパス', () => {
  it('軸の値を -2〜2 の整数に収める', () => {
    expect([-9, -2, -1.4, 0, 1.6, 2, 7].map(clampAxis)).toEqual([-2, -2, -1, 0, 2, 2, 2]);
    expect(clampAxis(Number.NaN)).toBe(0);
  });

  it('1つの軸だけを変え、ほかの軸は保つ', () => {
    const bold = withAxis(axes, 'boldness', 2);
    expect(bold).toEqual({ boldness: 2, empathy: 0, divergence: 0 });
    expect(withAxis(bold, 'divergence', -5)).toEqual({ boldness: 2, empathy: 0, divergence: -2 });
    expect(axes.boldness).toBe(0);
  });

  it('すべて 0 なら「指定なし」', () => {
    expect(isNeutralAxes(NEUTRAL_AXES)).toBe(true);
    expect(isNeutralAxes(withAxis(axes, 'empathy', -1))).toBe(false);
  });

  it('段階ごとの文言のキーを選ぶ（範囲の外は端の段階にする）', () => {
    expect([-2, -1, 0, 1, 2].map((value) => axisStepKey('boldness', value))).toEqual([
      'boldnessM2',
      'boldnessM1',
      'axisUnset',
      'boldnessP1',
      'boldnessP2',
    ]);
    expect(axisStepKey('divergence', 7)).toBe('divergenceP2');
    expect(axisStepKey('empathy', Number.NaN)).toBe('axisUnset');
  });
});

describe('呼称', () => {
  it('上限の文字数を符号位置で数えて切る', () => {
    const long = '🦊'.repeat(PERSONA_SLOT_MAX + 3);
    expect([...withAddress(address, 'firstPerson', long).firstPerson]).toHaveLength(PERSONA_SLOT_MAX);
    expect(withAddress(address, 'user', 'マスター')).toEqual({ ...address, user: 'マスター' });
  });

  it('指定してある呼称だけを、一人称・あなた・仲間・口癖の順に返す', () => {
    const filled = { firstPerson: ' ボク ', user: '', peers: '〜さん', catchphrase: '〜なのです' };
    expect(filledAddress(filled)).toEqual(['ボク', '〜さん', '〜なのです']);
    expect(filledAddress(address)).toEqual([]);
  });
});

describe('個別の仕事ルール', () => {
  it('前後の空白を除いて符号位置で数える', () => {
    expect(instructionsLength('  結論から🦊  \n')).toBe(5);
    expect(instructionsLength('')).toBe(0);
  });

  it('上限までは通し、1文字でも超えたら知らせる', () => {
    expect(checkInstructions('あ'.repeat(PERSONA_INSTRUCTIONS_MAX))).toBeNull();
    expect(checkInstructions(`  ${'🦊'.repeat(PERSONA_INSTRUCTIONS_MAX)}  `)).toBeNull();
    expect(checkInstructions('あ'.repeat(PERSONA_INSTRUCTIONS_MAX + 1))).toBe(
      '個別の仕事ルールは 4000 文字以内にしてください',
    );
  });
});
