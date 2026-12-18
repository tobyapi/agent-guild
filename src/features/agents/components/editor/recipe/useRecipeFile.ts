// 人格レシピ（.guild-persona.json）の書き出しと読み込み。読み込んだ値は、項目ごとに下書きへ流し込む（保存はしない）
import { useState } from 'react';
import { useFrameChoices } from '@/features/frames';
import { notifyInfo, reportError } from '@/shared/ui';
import { agentsApi } from '../../../api';
import { tRecipe } from '../../../i18n/recipe';
import type { AgentDraft, DraftUpdate } from '../../../model/draftTypes';
import {
  applyRecipe,
  RECIPE_DRAFT_KEYS,
  RECIPE_MAX_BYTES,
  recipeFileName,
  recipeFromDraft,
  serializeRecipe,
} from '../../../model/recipe';
import { parseRecipe } from '../../../model/recipeParse';
import { recipeFieldsText, recipeProblemMessage } from './recipeProblem';

export interface RecipeFile {
  exporting: boolean;
  /** 書き出せない・読み込めない理由（その場に出す） */
  problem: string | null;
  exportRecipe: () => Promise<void>;
  importFile: (file: File) => Promise<void>;
}

/** 読み込んだレシピの枠のうち使えるもの: この端末で選べる枠（内蔵と、描いてもらった枠）と、いま選んでいる枠 */
function knownFrames(choices: readonly { id: string }[], current: string): string[] {
  return [...choices.map((choice) => choice.id), ...(current ? [current] : [])];
}

export function useRecipeFile(draft: AgentDraft, update: DraftUpdate): RecipeFile {
  const [exporting, setExporting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const frameChoices = useFrameChoices();

  const exportRecipe = async () => {
    setProblem(null);
    const recipe = recipeFromDraft(draft);
    const text = serializeRecipe(recipe);
    // 書き出したファイルは、そのまま読み込めること（長すぎる入力などは、ここで止めて直してもらう）
    const check = parseRecipe(text);
    if (!check.ok) {
      const { problem: found } = check;
      setProblem(
        found.kind === 'invalid'
          ? tRecipe('exportInvalid', { fields: recipeFieldsText(found.fields) })
          : recipeProblemMessage(found),
      );
      return;
    }
    setExporting(true);
    try {
      const path = await agentsApi.exportTextFile(recipeFileName(recipe.name), text);
      if (path !== null) notifyInfo(tRecipe('exported', { path }));
    } catch (error) {
      reportError(error);
    } finally {
      setExporting(false);
    }
  };

  const importFile = async (file: File) => {
    setProblem(null);
    if (file.size > RECIPE_MAX_BYTES) return setProblem(recipeProblemMessage({ kind: 'tooLarge' }));
    let source: string;
    try {
      source = await file.text();
    } catch {
      return setProblem(tRecipe('readFailed'));
    }
    const parsed = parseRecipe(source);
    if (!parsed.ok) return setProblem(recipeProblemMessage(parsed.problem));
    const next = applyRecipe(draft, parsed.recipe, { frames: knownFrames(frameChoices, draft.frame) });
    for (const key of RECIPE_DRAFT_KEYS) {
      if (next[key] !== draft[key]) update(key, next[key]);
    }
    const { name } = parsed.recipe;
    notifyInfo(name ? tRecipe('imported', { name }) : tRecipe('importedUnnamed'));
  };

  return { exporting, problem, exportRecipe, importFile };
}
