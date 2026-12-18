import { describe, expect, it } from 'vitest';
import type { Persona } from '@/shared/types/domain';
import { behaviorFixture } from './behaviorFixtures.test-support';
import { defaultPersona, instructionsExcess, isPlainPersona, normalizePersona } from './persona';

interface Case {
  name: string;
  input: Persona;
  /** instructions をこの回数くり返してから渡す（長すぎる入力の例） */
  repeatInstructions?: number;
  result: Persona | null;
}

describe('人格の正規化（contracts/behavior/persona.json。正は Rust）', () => {
  it.each(behaviorFixture<Case[]>('persona.json'))('$name', ({ input, repeatInstructions, result }) => {
    const instructions = input.instructions.repeat(repeatInstructions ?? 1);
    expect(normalizePersona({ ...input, instructions })).toEqual(result);
  });

  it('既定の人格は何も決めていない（場面の使い分けは smart）', () => {
    const persona = defaultPersona();
    expect(isPlainPersona(persona)).toBe(true);
    expect(persona.modulation).toBe('smart');
    expect(normalizePersona(persona)).toEqual(persona);
    expect(isPlainPersona({ ...persona, axes: { ...persona.axes, empathy: 1 } })).toBe(false);
  });

  it('仕事ルールの超過は文字数で数える', () => {
    expect(instructionsExcess('字'.repeat(4000))).toBe(0);
    expect(instructionsExcess(`  ${'🎉'.repeat(4003)}  `)).toBe(3);
  });
});
