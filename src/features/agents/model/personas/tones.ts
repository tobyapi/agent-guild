// 話し方のプリセット（文面の正は docs/persona-presets.md。足すときは表と同じ変更で直し、id は一度出したら変えない）。
// 名前・文面・見本は翻訳表（i18n/tones。日本語が正）から、いまの言語で引く。
// text はそのままシステムプロンプトの「口調」に入る。sample は選ぶ前に雰囲気を見せる見本の一文（プロンプトには入れない）。
import { currentLanguage } from '@/shared/i18n';
import type { Language } from '@/shared/types/domain';
import { toneTextIn } from '../../i18n/tones';
import type { PresetGroup, TonePreset } from './types';

const ENTRIES = [
  { id: 'polite' },
  { id: 'friendly-polite' },
  { id: 'casual' },
  { id: 'terse' },
  { id: 'business' },
  { id: 'teacher' },
  { id: 'energetic' },
  { id: 'reasoning' },
  { id: 'gentle' },
  { id: 'kansai' },
  { id: 'butler' },
  { id: 'samurai' },
  { id: 'rural' },
  { id: 'urban' },
  // キャラクター（ラノベ・漫画・アニメの女性キャラクター風の類型）。性格にも同じ id・label の対がある
  { id: 'tsundere', group: 'character' },
  { id: 'ojousama', group: 'character' },
  { id: 'kuudere', group: 'character' },
  { id: 'onee-san', group: 'character' },
  { id: 'gyaru', group: 'character' },
  { id: 'bokukko', group: 'character' },
  { id: 'kouhai', group: 'character' },
] as const satisfies ReadonlyArray<{ id: string; group?: PresetGroup }>;

export type ToneId = (typeof ENTRIES)[number]['id'];

/** その言語での話し方のプリセット（言語を切り替えたとき、同じプリセットの文面へ移すために使う） */
export function tonesIn(language: Language): TonePreset[] {
  return ENTRIES.map((entry) => ({
    ...entry,
    label: toneTextIn(language, `${entry.id}.label`),
    text: toneTextIn(language, `${entry.id}.text`),
    sample: toneTextIn(language, `${entry.id}.sample`),
  }));
}

/** 話し方のプリセット（いまの言語の名前・文面・見本） */
export function tones(): TonePreset[] {
  return tonesIn(currentLanguage());
}
