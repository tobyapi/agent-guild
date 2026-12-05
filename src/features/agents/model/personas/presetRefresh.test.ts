import { describe, expect, it } from 'vitest';
import { applyLanguage, currentLanguage } from '@/shared/i18n';
import snapshot from '../../../../../src-tauri/src/infrastructure/sqlite/persona-presets-refresh.json';
import { personalities } from './personalities';
import { tones } from './tones';

const languages = ['ja', 'en', 'zh-Hans', 'zh-Hant', 'ko'] as const;
const normalize = (value: string) => value.trim().replace(/\r\n?/g, '\n');

describe('初回データ更新のプリセット文面', () => {
  it.each(languages)('%s の旧プリセットを同じ id・言語の改訂文面へ対応させる', (language) => {
    const previous = currentLanguage();
    try {
      applyLanguage(language);
      const cases = [
        [snapshot.personalities, personalities(), 20],
        [snapshot.tones, tones(), 19],
      ] as const;
      for (const [rows, presets, expectedCount] of cases) {
        const matching = rows.filter((row) => row.language === language);
        expect(matching).toHaveLength(expectedCount);
        for (const row of matching) {
          expect(presets.find(({ id }) => id === row.id)?.text).toBe(row.replacement);
        }
      }
    } finally {
      applyLanguage(previous);
    }
  });

  it.each([snapshot.personalities, snapshot.tones].map((rows) => ({ rows })))(
    '正規化後の旧文面の対応先が一意で、再実行しても別の文面に連鎖しない',
    ({ rows }) => {
      const byOriginal = new Map(rows.map((row) => [normalize(row.original), row.replacement]));
      expect(byOriginal.size).toBe(rows.length);
      expect(byOriginal.has('')).toBe(false);
      for (const row of rows) {
        expect(byOriginal.get(normalize(row.replacement)) ?? row.replacement).toBe(row.replacement);
      }
    },
  );
});
