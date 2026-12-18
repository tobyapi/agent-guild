// 画面の言語を切り替えたとき、プリセットそのままの性格・口調を新しい言語の文面へ移す。純粋な関数。
// 入力欄の文面が前の言語のプリセットとちょうど同じときだけ移し、書き換えた文面には触れない。
import type { Language } from '@/shared/types/domain';
import { personalitiesIn } from './personalities';
import { findPreset, matchingPreset } from './presetText';
import { tonesIn } from './tones';
import type { PersonaPreset } from './types';

/** from の表のプリセットとちょうど同じ文面なら、to の表の同じ id の文面にする。違えば元のまま */
export function presetTextIn(value: string, from: readonly PersonaPreset[], to: readonly PersonaPreset[]): string {
  const preset = matchingPreset(from, value);
  return (preset && findPreset(to, preset.id)?.text) ?? value;
}

/** 性格と口調を、前の言語のプリセットそのままなら新しい言語の文面にする（どちらも変わらなければ同じ値を返す） */
export function followPresetLanguage<T extends { personality: string; tone: string }>(
  draft: T,
  from: Language,
  to: Language,
): T {
  if (from === to) return draft;
  const personality = presetTextIn(draft.personality, personalitiesIn(from), personalitiesIn(to));
  const tone = presetTextIn(draft.tone, tonesIn(from), tonesIn(to));
  return personality === draft.personality && tone === draft.tone ? draft : { ...draft, personality, tone };
}
