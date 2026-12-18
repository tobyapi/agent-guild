import { describe, expect, it } from 'vitest';
import { VOICE_MODES, voiceModesIn } from '@/shared/lib/voice';
import type { VoiceMode } from '@/shared/lib/voice';
import { searchVoiceModes, selectedVoiceTitles } from './voiceCatalog';

const ids = (query: string, modes: readonly VoiceMode[] = VOICE_MODES) =>
  searchVoiceModes(modes, query).map((mode) => mode.id);

describe('searchVoiceModes', () => {
  it('空の検索はすべて返し、題・使いどころ・別名のどれでも探せる', () => {
    expect(searchVoiceModes(VOICE_MODES, '  ')).toHaveLength(VOICE_MODES.length);
    expect(ids('走り書き')).toEqual(['mivg']);
    expect(ids('書き散らし')).toEqual(['mivg']);
    expect(ids('念押し')).toEqual(['zuaf']);
    expect(ids('どこにもない言葉')).toEqual([]);
  });

  it('語をすべて含むものだけを返し、全角・大文字小文字の違いは無視する', () => {
    expect(ids('比喩 草木')).toEqual(['t9ju']);
    const english = voiceModesIn('en');
    expect(ids('ＱＵＩＣＫ notes', english)).toEqual(['mivg']);
    expect(ids('jottings', english)).toEqual(['mivg']);
  });
});

describe('selectedVoiceTitles', () => {
  it('選んだ順に、その言語の題を返す（知らない id は出さない）', () => {
    const value = { styles: ['oftg', 'unknown', 'mivg'] };
    expect(selectedVoiceTitles(value, VOICE_MODES)).toEqual(['用語ほどき', '走り書き']);
    expect(selectedVoiceTitles(value, voiceModesIn('en'))).toEqual(['Unpacking terms', 'Quick notes']);
    expect(selectedVoiceTitles({ styles: [] }, VOICE_MODES)).toEqual([]);
  });
});
