// agents の人格タブ（4層ペルソナ）の文言の引き方（表は言語ごとのファイル。日本語が正）
import { createTranslator } from '@/shared/i18n';
import { en } from './en';
import { ja } from './ja';
import { ko } from './ko';
import { zhHans } from './zhHans';
import { zhHant } from './zhHant';

export const tPersona = createTranslator({ ja, en, 'zh-Hans': zhHans, 'zh-Hant': zhHant, ko });
/** 人格タブの文言のキー（軸や項目ごとにキーを選ぶ部品が使う） */
export type PersonaTextKey = keyof typeof ja;
