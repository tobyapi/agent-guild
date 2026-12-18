// 性格のプリセットの文言の引き方（表は言語ごとのファイル。日本語が正）
import { createTranslator, format } from '@/shared/i18n';
import type { Language } from '@/shared/types/domain';
import { en } from './en';
import { ja } from './ja';
import { ko } from './ko';
import { zhHans } from './zhHans';
import { zhHant } from './zhHant';

const TABLES = { ja, en, 'zh-Hans': zhHans, 'zh-Hant': zhHant, ko };

export const tPersonality = createTranslator(TABLES);

/** いまの言語ではなく、指定した言語の表から引く（言語を切り替えたとき、前の言語のプリセットの文面を見分けるため） */
export function personalityTextIn(language: Language, key: keyof typeof ja): string {
  return format(TABLES[language][key]);
}
