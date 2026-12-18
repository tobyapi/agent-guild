import { describe, expect, it } from 'vitest';
import { MOTIF_NOTES, MOTIF_TIMBRES, noteFrequency } from '../model/motif';
import { MAX_OVERTONE_HZ, motifTones, NOTE_GAP_S, TIMBRES } from './timbres';

describe('音色の定義', () => {
  it.each(MOTIF_TIMBRES)('%s は基音を持ち、短く、控えめな大きさで鳴る', (timbre) => {
    const overtones = TIMBRES[timbre];
    expect(overtones.some((overtone) => overtone.ratio === 1)).toBe(true);
    for (const overtone of overtones) {
      expect(overtone.decay).toBeGreaterThan(0);
      expect(overtone.decay).toBeLessThan(0.8);
      expect(overtone.gain).toBeGreaterThan(0);
      expect(overtone.gain).toBeLessThanOrEqual(1);
    }
    expect(overtones.reduce((sum, overtone) => sum + overtone.gain, 0)).toBeLessThanOrEqual(1);
  });

  it('音色ごとに倍音の並びが違う', () => {
    const shapes = MOTIF_TIMBRES.map((timbre) => JSON.stringify(TIMBRES[timbre]));
    expect(new Set(shapes).size).toBe(MOTIF_TIMBRES.length);
  });
});

describe('motifTones', () => {
  it('1音目のあと、少し遅れて2音目を鳴らす（全体で1秒に収まる）', () => {
    const tones = motifTones({ timbre: 'marimba', notes: [7, 12] });
    expect(tones.map((tone) => tone.at)).toEqual([0, 0, NOTE_GAP_S, NOTE_GAP_S]);
    expect(tones[0]?.freq).toBeCloseTo(noteFrequency(7), 6);
    expect(tones[2]?.freq).toBeCloseTo(noteFrequency(12), 6);
    expect(Math.max(...tones.map((tone) => tone.at + tone.decay))).toBeLessThan(1);
  });

  it('どの音色・どの音でも基音は必ず鳴り、高すぎる倍音は鳴らさない', () => {
    for (const timbre of MOTIF_TIMBRES) {
      for (const step of MOTIF_NOTES) {
        const tones = motifTones({ timbre, notes: [step, step] });
        const settled = tones.map((tone) => tone.endFreq ?? tone.freq);
        expect(settled.some((freq) => Math.abs(freq - noteFrequency(step)) < 0.001)).toBe(true);
        settled.forEach((freq) => expect(freq).toBeLessThanOrEqual(MAX_OVERTONE_HZ));
      }
    }
  });

  it('いちばん高い音では、ベルの高い倍音を省く', () => {
    const low = motifTones({ timbre: 'bell', notes: [0, 0] });
    const high = motifTones({ timbre: 'bell', notes: [24, 24] });
    expect(low).toHaveLength(TIMBRES.bell.length * 2);
    expect(high.length).toBeLessThan(low.length);
  });

  it('ピッツィカートは、わずかに高く鳴りはじめて本来の高さに落ち着く', () => {
    const [first] = motifTones({ timbre: 'pizzicato', notes: [9, 12] });
    expect(first?.endFreq).toBeCloseTo(noteFrequency(9), 6);
    expect(first?.freq).toBeGreaterThan(noteFrequency(9));
    expect(first?.glide).toBeLessThan(0.1);
  });
});
