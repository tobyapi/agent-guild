// 数の書き方は表示の言語に合わせる（描画のたびに引く）
import { currentLanguage } from '@/shared/i18n';

/** 例: 1200 → "1,200" */
export function formatCount(value: number): string {
  return new Intl.NumberFormat(currentLanguage()).format(value);
}
