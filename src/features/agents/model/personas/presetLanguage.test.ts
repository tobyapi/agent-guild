import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '@/shared/i18n';
import { personalitiesIn } from './personalities';
import { followPresetLanguage, presetTextIn } from './presetLanguage';
import { tonesIn } from './tones';

const languages = LANGUAGES.map((option) => option.value);
const pairs = languages.flatMap((from) => languages.filter((to) => to !== from).map((to) => ({ from, to })));
const tables = [
  { name: '性格', presetsIn: personalitiesIn },
  { name: '口調', presetsIn: tonesIn },
] as const;

describe('言語の切り替えに合わせたプリセットの文面', () => {
  it.each(pairs)('$from のプリセットそのままの文面は、同じプリセットの $to の文面になる', ({ from, to }) => {
    for (const { presetsIn } of tables) {
      const source = presetsIn(from);
      const target = presetsIn(to);
      for (const [index, preset] of source.entries()) {
        expect(target[index]?.id).toBe(preset.id);
        expect(presetTextIn(preset.text, source, target), preset.id).toBe(target[index]?.text);
        // 前後の空白だけが違う文面も、プリセットそのままとして扱う
        expect(presetTextIn(`  ${preset.text}\n`, source, target), preset.id).toBe(target[index]?.text);
      }
    }
  });

  it.each(languages)('%s の文面はプリセットごとに違う（別のプリセットへ取り違えない）', (language) => {
    for (const { presetsIn } of tables) {
      const texts = presetsIn(language).map((preset) => preset.text);
      expect(new Set(texts).size).toBe(texts.length);
      expect(texts.every((text) => text === text.trim() && text !== '')).toBe(true);
    }
  });

  it('書き換えた文面・空欄・別の言語の文面には触れない', () => {
    const ja = personalitiesIn('ja');
    const en = personalitiesIn('en');
    const careful = ja.find((preset) => preset.id === 'careful')!;
    expect(presetTextIn(`${careful.text}ただし締め切りは守る。`, ja, en)).toBe(`${careful.text}ただし締め切りは守る。`);
    expect(presetTextIn('', ja, en)).toBe('');
    expect(presetTextIn('   ', ja, en)).toBe('   ');
    // 韓国語の画面へ切り替えても、英語のプリセットの文面は前の言語（日本語）のものではないので残す
    expect(presetTextIn(en[0]!.text, ja, personalitiesIn('ko'))).toBe(en[0]!.text);
  });

  it('性格と口調をまとめて移し、言語をひと回りすると元の文面に戻る', () => {
    const personality = personalitiesIn('ja').find((preset) => preset.id === 'careful')!.text;
    const tone = tonesIn('ja').find((preset) => preset.id === 'polite')!.text;
    const draft = { name: 'ハル', personality, tone };
    const english = followPresetLanguage(draft, 'ja', 'en');
    expect(english).toEqual({
      name: 'ハル',
      personality: personalitiesIn('en').find((preset) => preset.id === 'careful')!.text,
      tone: tonesIn('en').find((preset) => preset.id === 'polite')!.text,
    });
    const korean = followPresetLanguage(english, 'en', 'ko');
    expect(followPresetLanguage(followPresetLanguage(korean, 'ko', 'zh-Hant'), 'zh-Hant', 'ja')).toEqual(draft);
  });

  it('片方だけがプリセットならそれだけを移し、変わらなければ同じ値を返す', () => {
    const tone = tonesIn('ja').find((preset) => preset.id === 'casual')!.text;
    const mixed = { personality: '自分で書いた性格', tone };
    expect(followPresetLanguage(mixed, 'ja', 'en')).toEqual({
      personality: '自分で書いた性格',
      tone: tonesIn('en').find((preset) => preset.id === 'casual')!.text,
    });
    const custom = { personality: '自分で書いた性格', tone: 'ゆっくり話す。' };
    expect(followPresetLanguage(custom, 'ja', 'en')).toBe(custom);
    expect(followPresetLanguage(mixed, 'ja', 'ja')).toBe(mixed);
  });
});
