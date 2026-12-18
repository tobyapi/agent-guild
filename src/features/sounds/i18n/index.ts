// sounds の文言の引き方（表は言語ごとのファイル。日本語が正）
import { createTranslator } from '@/shared/i18n';
import type { MotifTimbre } from '../model/motif';
import { en } from './en';
import { ja } from './ja';
import { ko } from './ko';
import { zhHans } from './zhHans';
import { zhHant } from './zhHant';

export const t = createTranslator({ ja, en, 'zh-Hans': zhHans, 'zh-Hant': zhHant, ko });

/** 設定ダイアログの区画の見出し（区画の枠は settings が描く） */
export function soundSectionTitle(): string {
  return t('sectionTitle');
}

/** 音色の名前（選んでいる言語で） */
export function motifTimbreLabel(timbre: MotifTimbre): string {
  const labels: Record<MotifTimbre, string> = {
    marimba: t('timbreMarimba'),
    bell: t('timbreBell'),
    pizzicato: t('timbrePizzicato'),
    xylophone: t('timbreXylophone'),
  };
  return labels[timbre];
}
