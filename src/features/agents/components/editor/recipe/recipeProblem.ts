// 人格レシピを読めなかった理由を、利用者の言葉にする（何が起きたか → どうすればよいか）
import { tRecipe } from '../../../i18n/recipe';
import { RECIPE_MAX_BYTES } from '../../../model/recipe';
import type { RecipeProblem } from '../../../model/recipeParse';

/** レシピの項目の道筋 → 画面の項目名。人格の細かい項目（思考コンパス・呼称など）は「人格の設定」にまとめる */
const FIELD_KEYS = {
  name: 'fieldName',
  avatar: 'fieldAvatar',
  color: 'fieldColor',
  frame: 'fieldFrame',
  role: 'fieldRole',
  expertise: 'fieldExpertise',
  personality: 'fieldPersonality',
  tone: 'fieldTone',
  voice: 'fieldVoice',
  'persona.instructions': 'fieldInstructions',
} as const;

function fieldLabel(path: string): string {
  const key = Object.hasOwn(FIELD_KEYS, path) ? FIELD_KEYS[path as keyof typeof FIELD_KEYS] : 'fieldPersona';
  return tRecipe(key);
}

/** 問題のあった項目の名前を並べる（同じ名前は1回だけ） */
export function recipeFieldsText(paths: readonly string[]): string {
  return [...new Set(paths.map(fieldLabel))].join(tRecipe('fieldSeparator'));
}

export function recipeProblemMessage(problem: RecipeProblem): string {
  switch (problem.kind) {
    case 'tooLarge':
      return tRecipe('tooLarge', { size: RECIPE_MAX_BYTES / 1024 });
    case 'notJson':
      return tRecipe('notJson');
    case 'wrongFormat':
      return tRecipe('wrongFormat');
    case 'invalid':
      return tRecipe('invalid', { fields: recipeFieldsText(problem.fields) });
  }
}
