// 人格レシピ（.guild-persona.json）の読み取り。形式の文字列は厳密に見て、知らないキーは無視する。
// 長さの上限は編集画面の検証と同じ（名前32文字・絵文字のアバター16文字・仕事ルール4000文字。呼称は40文字に切る）。
import { EMOJI_AVATAR_MAX } from '@/shared/lib/avatar';
import { isHexColor } from '@/shared/lib/colors';
import { isFrameIdShape } from '@/shared/lib/frames';
import { MEMBER_NAME_MAX } from '@/shared/lib/names';
import { defaultPersona, MOTIF_NOTE_MAX, normalizePersona, PERSONA_INSTRUCTIONS_MAX } from '@/shared/lib/persona';
import { textLength } from '@/shared/lib/validation';
import { normalizeVoice } from '@/shared/lib/voice';
import type { AddressSlots, MindAxes, Modulation, Motif, Persona, VoiceIntensity } from '@/shared/types/domain';
import type { VoiceSettings } from '@/shared/types/domain';
import { RECIPE_FORMAT, RECIPE_MAX_BYTES } from './recipe';
import type { PersonaRecipe } from './recipe';

/** 読めなかった理由。invalid の fields は JSON のキーの道筋（例: persona.axes.boldness） */
export type RecipeProblem =
  { kind: 'tooLarge' } | { kind: 'notJson' } | { kind: 'wrongFormat' } | { kind: 'invalid'; fields: string[] };

export type RecipeParse = { ok: true; recipe: PersonaRecipe } | { ok: false; problem: RecipeProblem };

type Fields = Record<string, unknown>;
/** 読めなかった項目を足していく先 */
type Problems = string[];

interface TextRule {
  /** 問題として知らせる道筋（省略すればキーそのまま） */
  at?: string;
  max?: number;
  /** キーがないときの値（省略すれば、ないことも問題にする） */
  fallback?: string;
}

const INTENSITIES: readonly VoiceIntensity[] = ['faint', 'standard', 'rich'];
const MODULATIONS: readonly Modulation[] = ['smart', 'always'];

const isRecord = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isList = (value: unknown): value is unknown[] => Array.isArray(value);
const rejected = (problem: RecipeProblem): RecipeParse => ({ ok: false, problem });

/** 文字列の項目（前後の空白を除く） */
function text(from: Fields, key: string, problems: Problems, rule: TextRule = {}): string {
  const value = from[key];
  if (value === undefined && rule.fallback !== undefined) return rule.fallback;
  if (typeof value === 'string' && textLength(value.trim()) <= (rule.max ?? Infinity)) return value.trim();
  problems.push(rule.at ?? key);
  return '';
}

/** 絵文字などの短い文字だけを受け取る（画像の data URL は長さで弾かれる。レシピには入れない決まり） */
function avatar(from: Fields, problems: Problems): Pick<PersonaRecipe, 'avatar'> {
  if (from.avatar === undefined) return {};
  const value = text(from, 'avatar', problems, { max: EMOJI_AVATAR_MAX });
  return value === '' ? {} : { avatar: value };
}

/** 形の決まった文字列（色・枠の ID） */
function shaped(from: Fields, key: string, problems: Problems, valid: (value: string) => boolean): string {
  const value = from[key];
  if (typeof value === 'string' && valid(value.trim())) return value.trim();
  problems.push(key);
  return '';
}

/** 知らない文体の ID は捨てて、使えるものだけ残す */
function voice(value: unknown, problems: Problems): VoiceSettings {
  const styles = isRecord(value) ? value.styles : undefined;
  if (isList(styles) && styles.every((id) => typeof id === 'string')) return normalizeVoice({ styles });
  problems.push('voice');
  return { styles: [] };
}

/** 人格の中のオブジェクト（キーがなければ空として読み、既定値にする） */
function part(from: Fields, key: string, problems: Problems): Fields {
  const value = from[key];
  if (value === undefined) return {};
  if (isRecord(value)) return value;
  problems.push(`persona.${key}`);
  return {};
}

function axes(from: Fields, problems: Problems): MindAxes {
  const read = (key: keyof MindAxes): number => {
    const value = from[key] ?? 0;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    problems.push(`persona.axes.${key}`);
    return 0;
  };
  return { boldness: read('boldness'), empathy: read('empathy'), divergence: read('divergence') };
}

function address(from: Fields, problems: Problems): AddressSlots {
  const read = (key: keyof AddressSlots) => text(from, key, problems, { at: `persona.address.${key}`, fallback: '' });
  return {
    firstPerson: read('firstPerson'),
    user: read('user'),
    peers: read('peers'),
    catchphrase: read('catchphrase'),
  };
}

function choice<T extends string>(
  from: Fields,
  key: string,
  problems: Problems,
  choices: readonly T[],
  fallback: T,
): T {
  const value = from[key];
  if (value === undefined) return fallback;
  const found = choices.find((candidate) => candidate === value);
  if (found === undefined) problems.push(`persona.${key}`);
  return found ?? fallback;
}

const isNote = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MOTIF_NOTE_MAX;

/** 音色（なければ null = 自動で決める）。音は 0〜24 の整数2つ */
function motif(value: unknown, problems: Problems): Motif | null {
  if (value === undefined || value === null) return null;
  const notes = isRecord(value) ? value.notes : undefined;
  if (isRecord(value) && typeof value.timbre === 'string' && isList(notes) && notes.length === 2) {
    const [first, second] = notes;
    if (isNote(first) && isNote(second)) return { timbre: value.timbre, notes: [first, second] };
  }
  problems.push('persona.motif');
  return null;
}

/** 4層ペルソナ。欠けた項目は既定値（保存したデータの読み方と同じ）、型の違う項目は問題にする */
function persona(value: unknown, problems: Problems): Persona {
  const defaults = defaultPersona();
  if (!isRecord(value)) {
    problems.push('persona');
    return defaults;
  }
  const read: Persona = {
    instructions: text(value, 'instructions', problems, {
      at: 'persona.instructions',
      max: PERSONA_INSTRUCTIONS_MAX,
      fallback: '',
    }),
    axes: axes(part(value, 'axes', problems), problems),
    address: address(part(value, 'address', problems), problems),
    intensity: choice(value, 'intensity', problems, INTENSITIES, defaults.intensity),
    modulation: choice(value, 'modulation', problems, MODULATIONS, defaults.modulation),
    motif: motif(value.motif, problems),
  };
  return normalizePersona(read) ?? read;
}

function readRecipe(data: Fields): RecipeParse {
  const problems: Problems = [];
  const recipe: PersonaRecipe = {
    format: RECIPE_FORMAT,
    name: text(data, 'name', problems, { max: MEMBER_NAME_MAX }),
    ...avatar(data, problems),
    color: shaped(data, 'color', problems, isHexColor),
    frame: shaped(data, 'frame', problems, isFrameIdShape),
    role: text(data, 'role', problems),
    expertise: text(data, 'expertise', problems),
    personality: text(data, 'personality', problems),
    tone: text(data, 'tone', problems),
    voice: voice(data.voice, problems),
    persona: persona(data.persona, problems),
  };
  return problems.length > 0 ? rejected({ kind: 'invalid', fields: problems }) : { ok: true, recipe };
}

/** レシピのファイルの中身を読む。読めなければ理由を返す（画面がいまの言語の文にする） */
export function parseRecipe(source: string): RecipeParse {
  if (new TextEncoder().encode(source).length > RECIPE_MAX_BYTES) return rejected({ kind: 'tooLarge' });
  let data: unknown;
  try {
    // メモ帳などが先頭に付ける BOM は JSON の一部ではない
    data = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    return rejected({ kind: 'notJson' });
  }
  if (!isRecord(data) || data.format !== RECIPE_FORMAT) return rejected({ kind: 'wrongFormat' });
  return readRecipe(data);
}
