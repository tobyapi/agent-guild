// 4層ペルソナの既定値と正規化。正は Rust（guild-domain の agent/persona.rs）。実例は contracts/behavior/persona.json。
import type { AddressSlots, MindAxes, Persona } from '@/shared/types/domain';

/** 個別の仕事ルールの上限（文字数） */
export const PERSONA_INSTRUCTIONS_MAX = 4000;
/** 呼称（一人称など）1つの上限（文字数） */
export const PERSONA_SLOT_MAX = 40;
/** 思考コンパスの各軸の幅（-2〜2） */
export const PERSONA_AXIS_RANGE = 2;
/** 音色モチーフの音（基準音からの半音数）の上限 */
export const MOTIF_NOTE_MAX = 24;

export const AXIS_KEYS = ['boldness', 'empathy', 'divergence'] as const satisfies readonly (keyof MindAxes)[];
export const ADDRESS_KEYS = [
  'firstPerson',
  'user',
  'peers',
  'catchphrase',
] as const satisfies readonly (keyof AddressSlots)[];

/** 新しく作るエージェントの人格（場面の使い分けは smart） */
export function defaultPersona(): Persona {
  return {
    instructions: '',
    axes: { boldness: 0, empathy: 0, divergence: 0 },
    address: { firstPerson: '', user: '', peers: '', catchphrase: '' },
    intensity: 'standard',
    modulation: 'smart',
    motif: null,
  };
}

const chars = (text: string) => [...text];
const clampAxis = (value: number) => Math.min(Math.max(Math.trunc(value), -PERSONA_AXIS_RANGE), PERSONA_AXIS_RANGE);
const cleanSlot = (value: string) =>
  chars(value.split(/\s+/u).filter(Boolean).join(' ')).slice(0, PERSONA_SLOT_MAX).join('');

/** 個別の仕事ルールが上限を何文字超えているか（収まっていれば 0） */
export function instructionsExcess(instructions: string): number {
  return Math.max(chars(instructions.trim()).length - PERSONA_INSTRUCTIONS_MAX, 0);
}

/** 前後の空白を除き、範囲に収める。仕事ルールが長すぎれば null */
export function normalizePersona(persona: Persona): Persona | null {
  if (instructionsExcess(persona.instructions) > 0) return null;
  const { axes, address, motif } = persona;
  return {
    instructions: persona.instructions.trim(),
    axes: {
      boldness: clampAxis(axes.boldness),
      empathy: clampAxis(axes.empathy),
      divergence: clampAxis(axes.divergence),
    },
    address: {
      firstPerson: cleanSlot(address.firstPerson),
      user: cleanSlot(address.user),
      peers: cleanSlot(address.peers),
      catchphrase: cleanSlot(address.catchphrase),
    },
    intensity: persona.intensity,
    modulation: persona.modulation,
    motif: motif && {
      timbre: chars(motif.timbre.trim()).slice(0, PERSONA_SLOT_MAX).join(''),
      notes: [Math.min(motif.notes[0], MOTIF_NOTE_MAX), Math.min(motif.notes[1], MOTIF_NOTE_MAX)],
    },
  };
}

/** 既定から変えた項目があるか（何も決めていない人格はプロンプトに何も足さない） */
export function isPlainPersona(persona: Persona): boolean {
  return (
    persona.instructions.trim() === '' &&
    AXIS_KEYS.every((key) => persona.axes[key] === 0) &&
    ADDRESS_KEYS.every((key) => persona.address[key].trim() === '')
  );
}
