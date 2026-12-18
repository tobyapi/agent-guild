// 人格レシピ（.guild-persona.json）: エージェントの見た目と人格を1つのファイルにして持ち運ぶ。
//
// 形式（JSON。format の文字列で版を見分ける）:
//   {
//     "format": "agent-guild.persona.v1",
//     "name": "ルナ",
//     "avatar": "🌙",            … 絵文字などの短い文字のときだけ（画像の data URL は入れない）
//     "color": "#7ca2f6",
//     "frame": "builtin:oak",    … アイコンの枠の ID（'' は枠なし）
//     "role": "…", "expertise": "…", "personality": "…", "tone": "…",
//     "voice": { "styles": ["mivg"] },
//     "persona": { …Persona（仕事ルール・思考コンパス・呼称・濃さ・場面の使い分け・音色） }
//   }
// バックエンド・モデル・権限・タグ・振る舞いのスイッチは、わざと入れない（環境と役割ごとに決めるもの）。
// 読み取りは recipeParse.ts、複製の名前は recipeCopy.ts。
import { normalizePersona } from '@/shared/lib/persona';
import { normalizeVoice } from '@/shared/lib/voice';
import type { Persona, VoiceSettings } from '@/shared/types/domain';
import type { AgentDraft } from './draftTypes';

export const RECIPE_FORMAT = 'agent-guild.persona.v1';
export const RECIPE_EXTENSION = '.guild-persona.json';
/** レシピのファイルの上限（UTF-8 のバイト数。export_text_file の上限と同じ） */
export const RECIPE_MAX_BYTES = 256 * 1024;

export interface PersonaRecipe {
  format: typeof RECIPE_FORMAT;
  name: string;
  /** ないときは、流し込む先のアバターを変えない */
  avatar?: string;
  color: string;
  frame: string;
  role: string;
  expertise: string;
  personality: string;
  tone: string;
  voice: VoiceSettings;
  persona: Persona;
}

/** レシピが入力中の値のうち置き換える項目 */
export const RECIPE_DRAFT_KEYS = [
  'name',
  'avatar',
  'color',
  'frame',
  'role',
  'expertise',
  'personality',
  'tone',
  'voice',
  'persona',
] as const satisfies readonly (keyof AgentDraft)[];

/** レシピの材料（入力中の値でも、保存済みのエージェントでもよい） */
export type RecipeSource = Pick<AgentDraft, (typeof RECIPE_DRAFT_KEYS)[number]>;

/** いまの値をレシピにする。画像のアバターは入れない（大きく、本人の絵のことが多い） */
export function recipeFromDraft(source: RecipeSource): PersonaRecipe {
  const avatar = source.avatar.trim();
  return {
    format: RECIPE_FORMAT,
    name: source.name.trim(),
    ...(avatar === '' || avatar.startsWith('data:') ? {} : { avatar }),
    color: source.color,
    frame: source.frame.trim(),
    role: source.role.trim(),
    expertise: source.expertise.trim(),
    personality: source.personality.trim(),
    tone: source.tone.trim(),
    voice: normalizeVoice(source.voice),
    persona: normalizePersona(source.persona) ?? structuredClone(source.persona),
  };
}

/** ファイルに書く文字列（人が読める字下げつきの JSON） */
export function serializeRecipe(recipe: PersonaRecipe): string {
  return `${JSON.stringify(recipe, null, 2)}\n`;
}

const UNSAFE_FILE_CHARS = /[\\/:*?"<>|\p{Cc}]/gu;
const FILE_STEM_MAX = 64;

/** 書き出すファイルの名前（名前のうちファイル名に使えない字は _ にする。名前が空なら persona） */
export function recipeFileName(name: string): string {
  const stem = Array.from(name.trim().replace(UNSAFE_FILE_CHARS, '_')).slice(0, FILE_STEM_MAX).join('');
  return `${stem.replace(/^[.\s]+|[.\s]+$/g, '') || 'persona'}${RECIPE_EXTENSION}`;
}

export interface ApplyRecipeOptions {
  /**
   * いま選べる枠の ID。レシピの枠がこの中になければ、枠なしにする（ほかの端末で生成した枠は、ここにはない）。
   * 省略すれば枠をそのまま使う（この端末の中で作ったレシピ: 複製）
   */
  frames?: readonly string[];
}

/**
 * レシピの値を流し込んだ新しい入力値を返す。名前は入力が空のときだけ入れる
 * （編集中のエージェントの名前を、読み込みで書き換えない）
 */
export function applyRecipe(draft: AgentDraft, recipe: PersonaRecipe, options: ApplyRecipeOptions = {}): AgentDraft {
  const { frames } = options;
  return {
    ...draft,
    name: draft.name.trim() === '' ? recipe.name : draft.name,
    avatar: recipe.avatar ?? draft.avatar,
    color: recipe.color,
    frame: frames === undefined || frames.includes(recipe.frame) ? recipe.frame : '',
    role: recipe.role,
    expertise: recipe.expertise,
    personality: recipe.personality,
    tone: recipe.tone,
    voice: normalizeVoice(recipe.voice),
    persona: structuredClone(recipe.persona),
  };
}
