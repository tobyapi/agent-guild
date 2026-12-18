import { describe, expect, it } from 'vitest';
import cases from '../../../contracts/behavior/voice.json';
import { DEFAULT_VOICE, loadVoiceCard, localizeVoiceModes, normalizeVoice, VOICE_MODES, voiceModesIn } from './voice';

describe('会話文体の読み込み', () => {
  it.each(cases)('$input → $expected', ({ input, expected }) => {
    const normalized = normalizeVoice(input);
    expect(normalized).toEqual({ styles: expected });
    expect(normalizeVoice(normalized)).toEqual(normalized);
  });

  it('未保存はいつもの口調にする', () => {
    expect(normalizeVoice()).toEqual(DEFAULT_VOICE);
    expect(DEFAULT_VOICE).toEqual({ styles: [] });
  });

  it('カタログの文体をすべて送っても、組み立ては最初の1つだけ残す', () => {
    expect(VOICE_MODES).toHaveLength(18);
    expect(VOICE_MODES.filter((mode) => mode.group === 'structure')).toHaveLength(7);
    expect(VOICE_MODES.filter((mode) => mode.group === 'rhetoric')).toHaveLength(6);
    expect(VOICE_MODES.filter((mode) => mode.group === 'performance')).toHaveLength(5);
    const all = VOICE_MODES.map((mode) => mode.id);
    expect(normalizeVoice({ styles: all }).styles).toHaveLength(12);
  });
});

describe('文体の一覧の言語', () => {
  it('日本語はカタログのまま返す', () => {
    expect(voiceModesIn('ja')).toBe(VOICE_MODES);
  });

  it.each(['en', 'zh-Hans', 'zh-Hant', 'ko'] as const)('%s は題・使いどころ・別名だけを訳にする', (language) => {
    const modes = voiceModesIn(language);
    expect(modes.map(({ id, group, card }) => ({ id, group, card }))).toEqual(
      VOICE_MODES.map(({ id, group, card }) => ({ id, group, card })),
    );
    for (const mode of modes) {
      expect(mode.title.trim(), mode.id).not.toBe('');
      expect(mode.usage.trim(), mode.id).not.toBe('');
      expect(mode.aliases.length, mode.id).toBeGreaterThan(0);
    }
    // 漢字が同じ題（繁体字の「舞台台詞」など）はあるが、ほとんどは訳した題になる
    const translated = modes.filter((mode, index) => mode.title !== VOICE_MODES[index]?.title);
    expect(translated.length).toBeGreaterThan(VOICE_MODES.length / 2);
    expect(voiceModesIn(language)).toBe(modes);
  });

  it('英語の題と別名を引ける', () => {
    const quickNotes = voiceModesIn('en').find((mode) => mode.id === 'mivg');
    expect(quickNotes).toMatchObject({ title: 'Quick notes', usage: 'Short reports', aliases: ['Jottings'] });
  });

  it('訳のない言語・文体・項目は日本語に戻す', () => {
    expect(localizeVoiceModes(undefined)).toBe(VOICE_MODES);
    const modes = localizeVoiceModes({ mivg: { title: 'Quick notes' } });
    expect(modes.find((mode) => mode.id === 'mivg')).toMatchObject({
      title: 'Quick notes',
      usage: '短い報告',
      aliases: ['書き散らし'],
    });
    expect(modes.find((mode) => mode.id === 'iwkf')?.title).toBe('中立の報告');
    expect(modes).toHaveLength(VOICE_MODES.length);
  });
});

describe('文体カードの読み込み', () => {
  it('その言語のカードを読み、日本語は元のカードを読む', async () => {
    expect(await loadVoiceCard('mivg', 'en')).toContain('# Quick notes');
    expect(await loadVoiceCard('mivg', 'ja')).toContain('# 走り書き');
  });

  it.each(['ja', 'en', 'zh-Hans', 'zh-Hant', 'ko'] as const)(
    '%s で18の文体すべてのカードを読める',
    async (language) => {
      const cards = await Promise.all(VOICE_MODES.map((mode) => loadVoiceCard(mode.id, language)));
      expect(cards.every((card) => typeof card === 'string' && card.includes('## '))).toBe(true);
    },
  );

  it('知らない文体は null', async () => {
    expect(await loadVoiceCard('unknown', 'en')).toBeNull();
    expect(await loadVoiceCard('../catalog', 'ja')).toBeNull();
  });
});
