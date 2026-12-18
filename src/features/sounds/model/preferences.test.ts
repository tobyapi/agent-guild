import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SOUND_PREFERENCES,
  motifAudible,
  parseSoundPreferences,
  serializeSoundPreferences,
} from './preferences';

describe('parseSoundPreferences', () => {
  it('保存がなければ既定（自分宛てだけチャイム・見ていないときだけ）', () => {
    expect(parseSoundPreferences(null)).toEqual(DEFAULT_SOUND_PREFERENCES);
    expect(DEFAULT_SOUND_PREFERENCES).toMatchObject({ message: 'off', mention: 'chime', onlyWhenUnfocused: true });
  });

  it('保存した値を往復できる', () => {
    const preferences = {
      message: 'pop',
      mention: 'bell',
      volume: 0.25,
      onlyWhenUnfocused: false,
      motif: true,
      ambient: true,
    } as const;
    expect(parseSoundPreferences(serializeSoundPreferences(preferences))).toEqual(preferences);
  });

  it('壊れた JSON・JSON でない形は既定にする', () => {
    expect(parseSoundPreferences('{')).toEqual(DEFAULT_SOUND_PREFERENCES);
    expect(parseSoundPreferences('[1,2]')).toEqual(DEFAULT_SOUND_PREFERENCES);
    expect(parseSoundPreferences('"chime"')).toEqual(DEFAULT_SOUND_PREFERENCES);
  });

  it('項目ごとに、知らない値・足りない項目は既定で補い、音量は 0〜1 に収める', () => {
    const parsed = parseSoundPreferences(JSON.stringify({ message: 'trumpet', mention: 'off', volume: 3 }));
    expect(parsed).toEqual({
      message: 'off',
      mention: 'off',
      volume: 1,
      onlyWhenUnfocused: true,
      motif: false,
      ambient: false,
    });
    expect(parseSoundPreferences(JSON.stringify({ volume: -1 })).volume).toBe(0);
    expect(parseSoundPreferences(JSON.stringify({ volume: 'loud', onlyWhenUnfocused: 'yes' }))).toEqual(
      DEFAULT_SOUND_PREFERENCES,
    );
  });

  it('音色とアンビエントの項目がない以前の保存は、そのまま読めて両方オフになる', () => {
    const before = JSON.stringify({ message: 'wood', mention: 'bell', volume: 0.4, onlyWhenUnfocused: false });
    expect(parseSoundPreferences(before)).toEqual({
      message: 'wood',
      mention: 'bell',
      volume: 0.4,
      onlyWhenUnfocused: false,
      motif: false,
      ambient: false,
    });
    expect(DEFAULT_SOUND_PREFERENCES).toMatchObject({ motif: false, ambient: false });
  });

  it('音色とアンビエントは真偽値だけを受け取り、壊れた値は既定（オフ）にする', () => {
    expect(parseSoundPreferences(JSON.stringify({ motif: true, ambient: true }))).toMatchObject({
      motif: true,
      ambient: true,
    });
    expect(parseSoundPreferences(JSON.stringify({ motif: 'yes', ambient: 1 }))).toMatchObject({
      motif: false,
      ambient: false,
    });
    expect(parseSoundPreferences(JSON.stringify({ motif: null, ambient: [true] }))).toMatchObject({
      motif: false,
      ambient: false,
    });
  });
});

describe('motifAudible', () => {
  const on = { ...DEFAULT_SOUND_PREFERENCES, message: 'pop', motif: true } as const;

  it('返信の音を音色に替えているか、アンビエントがオンなら鳴る', () => {
    expect(motifAudible(DEFAULT_SOUND_PREFERENCES)).toBe(false);
    expect(motifAudible(on)).toBe(true);
    expect(motifAudible({ ...DEFAULT_SOUND_PREFERENCES, ambient: true })).toBe(true);
  });

  it('返信の音が「なし」のままの音色・音量 0 は鳴らない', () => {
    expect(motifAudible({ ...on, message: 'off' })).toBe(false);
    expect(motifAudible({ ...on, volume: 0 })).toBe(false);
    expect(motifAudible({ ...DEFAULT_SOUND_PREFERENCES, ambient: true, volume: 0 })).toBe(false);
  });
});
