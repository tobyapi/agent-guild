// 台本プレビューの台詞の表（画面の言語ごと。日本語が正で、どの言語も同じ形を持つ）
import type { Language } from '@/shared/types/domain';
import type { AuditionLanguage } from '../types';
import { en } from './en';
import { ja } from './ja';
import { ko } from './ko';
import { zhHans } from './zhHans';
import { zhHant } from './zhHant';

export const AUDITION_LINES: Readonly<Record<Language, AuditionLanguage>> = {
  ja,
  en,
  'zh-Hans': zhHans,
  'zh-Hant': zhHant,
  ko,
};
