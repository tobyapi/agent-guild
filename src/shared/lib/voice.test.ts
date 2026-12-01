import { describe, expect, it } from 'vitest';
import cases from '../../../contracts/behavior/voice.json';
import {
  DEFAULT_VOICE,
  migrateStoredVoice,
  migrateStoredVoiceMode,
  normalizeVoice,
  resolveVoiceMode,
  voiceProblem,
  VOICE_MODES,
} from './voice';

describe('会話文体の選択', () => {
  it.each(cases)('$input を $expected に解決する', ({ input, expected }) => {
    expect(resolveVoiceMode(input)).toBe(expected);
  });
  it('内部IDと文体名ではモードを選択できず、旧保存値は自動へ移る', () => {
    expect(VOICE_MODES).toHaveLength(27);
    for (const mode of VOICE_MODES) {
      for (const key of [mode.id, mode.title, ...mode.aliases]) {
        expect(resolveVoiceMode(key)).toBeNull();
        expect(migrateStoredVoiceMode(key)).toBe('auto');
      }
    }
    expect(migrateStoredVoiceMode('off')).toBe('off');
    expect(migrateStoredVoiceMode('fixed')).toBe('fixed');
    expect(DEFAULT_VOICE).toEqual({ mode: 'auto', intensity: 'weak' });
  });
});

describe('会話文体の指定', () => {
  it('選んだ順を保ち、重複は最初だけ残す。上限はない', () => {
    const voice = { mode: '指定', intensity: 'strong' as const, styles: ['mivg', ' em6k ', 'mivg'] };
    expect(voiceProblem(voice)).toBeNull();
    expect(normalizeVoice(voice)).toEqual({ mode: 'fixed', intensity: 'strong', styles: ['mivg', 'em6k'] });
    const all = VOICE_MODES.map((mode) => mode.id);
    expect(normalizeVoice({ mode: 'fixed', intensity: 'weak', styles: all }).styles).toEqual(all);
  });
  it('1つもないとき・一覧にない文体は保存できない', () => {
    expect(voiceProblem({ mode: 'fixed', intensity: 'weak' })).toBe('noStyles');
    expect(voiceProblem({ mode: 'fixed', intensity: 'weak', styles: [] })).toBe('noStyles');
    expect(voiceProblem({ mode: 'fixed', intensity: 'weak', styles: ['mivg', '走り書き'] })).toBe('unknownStyle');
    expect(voiceProblem({ mode: '045', intensity: 'weak' })).toBe('invalid');
  });
  it('自動・いつもの口調では文体の並びを送らない', () => {
    expect(normalizeVoice({ mode: 'auto', intensity: 'medium', styles: ['mivg'] })).toEqual({
      mode: 'auto',
      intensity: 'medium',
    });
    expect(voiceProblem({ mode: 'off', intensity: 'weak', styles: ['unknown'] })).toBeNull();
  });
  it('読み込み時: 正しい指定はそのまま、壊れた指定と旧値は自動へ（強度は保つ）', () => {
    const fixed = { mode: 'fixed', intensity: 'medium' as const, styles: ['hs0y', 'mivg'] };
    expect(migrateStoredVoice(fixed)).toEqual(fixed);
    expect(migrateStoredVoice({ mode: 'fixed', intensity: 'strong', styles: [] })).toEqual({
      mode: 'auto',
      intensity: 'strong',
    });
    expect(migrateStoredVoice({ mode: '045', intensity: 'strong' })).toEqual({ mode: 'auto', intensity: 'strong' });
    expect(migrateStoredVoice(undefined)).toEqual(DEFAULT_VOICE);
  });
});
