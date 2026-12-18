// 4層ペルソナ・容量ゲージ・表情の差分・表現の豊かさのスキーマ。
import type {
  AddressSlots,
  AgentExpressions,
  AuditionScene,
  AutonomyMode,
  Expressiveness,
  ExpressionSlot,
  MindAxes,
  Modulation,
  Motif,
  Persona,
  PromptGauge,
  VoiceIntensity,
} from '../domain';
import { arrayOf, isRecord, nullable, number, objectOf, oneOf, string } from '../schema';
import type { Schema, Validator } from '../schema';

export const autonomyMode = oneOf<AutonomyMode>({ activity: true, consolidate: true });
export const expressiveness = oneOf<Expressiveness>({ quiet: true, standard: true, rich: true });
export const auditionScene = oneOf<AuditionScene>({ greeting: true, report: true, critique: true, recovery: true });

const EXPRESSION_SLOTS: Record<ExpressionSlot, true> = {
  thinking: true,
  joy: true,
  focus: true,
  confused: true,
  eureka: true,
};

/** 2つの数だけの配列 */
const notePair: Validator = (value, path) =>
  Array.isArray(value) && value.length === 2 ? arrayOf(number)(value, path) : [`${path}: 数2つの配列ではありません`];

export const personaSchema = {
  instructions: string,
  axes: objectOf<MindAxes>({ boldness: number, empathy: number, divergence: number }),
  address: objectOf<AddressSlots>({ firstPerson: string, user: string, peers: string, catchphrase: string }),
  intensity: oneOf<VoiceIntensity>({ faint: true, standard: true, rich: true }),
  modulation: oneOf<Modulation>({ smart: true, always: true }),
  motif: nullable(objectOf<Motif>({ timbre: string, notes: notePair })),
} satisfies Schema<Persona>;

export const promptGaugeSchema = { used: number, persona: number, limit: number } satisfies Schema<PromptGauge>;

/** スロット名 → data URL。知らないスロットは契約のずれ */
export const agentExpressionsSchema: Validator = (value, path) => {
  if (!isRecord(value)) return [`${path}: オブジェクトではありません`];
  return Object.entries(value).flatMap(([slot, image]) =>
    slot in EXPRESSION_SLOTS ? string(image, `${path}.${slot}`) : [`${path}.${slot}: 知らない表情です`],
  );
};

/** この型の値として使えるか（保存した JSON の読み込みなどで使う） */
export const isAgentExpressions = (value: unknown): value is AgentExpressions =>
  agentExpressionsSchema(value, 'expressions').length === 0;
