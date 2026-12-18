import { describe, expect, it } from 'vitest';
import { AUTO_NOTES, MOTIF_NOTES, MOTIF_TIMBRES, motifFor, noteFrequency, noteName } from './motif';

const seeds = Array.from({ length: 240 }, (_, index) => `agent-${index}`);

describe('motifFor（おまかせ）', () => {
  it('同じ seed からは、何度呼んでも同じ音色と2音になる', () => {
    expect(motifFor('agent-1', null)).toEqual(motifFor('agent-1', null));
    expect(motifFor('', null)).toEqual(motifFor('', null));
    expect(motifFor('7b0c6f4e-3c1d-4a57-9d55-0d3f6f2a8c11', null)).toEqual(
      motifFor('7b0c6f4e-3c1d-4a57-9d55-0d3f6f2a8c11', null),
    );
  });

  it('2音は必ず別の音で、聞きやすい音階の中から選ぶ', () => {
    for (const seed of seeds) {
      const { timbre, notes } = motifFor(seed, null);
      expect(MOTIF_TIMBRES).toContain(timbre);
      expect(notes[0]).not.toBe(notes[1]);
      expect(AUTO_NOTES).toContain(notes[0]);
      expect(AUTO_NOTES).toContain(notes[1]);
    }
  });

  it('seed が違えば、音色も2音もばらける', () => {
    const motifs = seeds.map((seed) => motifFor(seed, null));
    const perTimbre = MOTIF_TIMBRES.map((timbre) => motifs.filter((motif) => motif.timbre === timbre).length);
    // 4つの音色のどれにも偏りすぎない（均等なら 60 ずつ）
    perTimbre.forEach((count) => expect(count).toBeGreaterThan(30));
    expect(new Set(motifs.map((motif) => motif.notes.join('-'))).size).toBeGreaterThanOrEqual(24);
    expect(new Set(motifs.map((motif) => `${motif.timbre}:${motif.notes.join('-')}`)).size).toBeGreaterThan(60);
  });

  it('よく似た ID でも、同じモチーフに固まらない', () => {
    const near = ['agent-1', 'agent-2', 'agent-3', 'agent-4', 'agent-5', 'agent-6'].map((seed) =>
      JSON.stringify(motifFor(seed, null)),
    );
    expect(new Set(near).size).toBeGreaterThanOrEqual(4);
  });
});

describe('motifFor（決めてある音色）', () => {
  it('知っている音色なら、決めたとおりに返す（同じ2音でもそのまま）', () => {
    expect(motifFor('agent-1', { timbre: 'bell', notes: [0, 24] })).toEqual({ timbre: 'bell', notes: [0, 24] });
    expect(motifFor('agent-1', { timbre: 'pizzicato', notes: [12, 12] })).toEqual({
      timbre: 'pizzicato',
      notes: [12, 12],
    });
  });

  it('知らない音色は、おまかせ（seed から決めたもの）に戻す', () => {
    expect(motifFor('agent-1', { timbre: 'theremin', notes: [3, 5] })).toEqual(motifFor('agent-1', null));
    expect(motifFor('agent-1', { timbre: '', notes: [3, 5] })).toEqual(motifFor('agent-1', null));
  });

  it('範囲の外・整数でない音は、0〜24 の整数に収める', () => {
    expect(motifFor('a', { timbre: 'marimba', notes: [-3, 99] }).notes).toEqual([0, 24]);
    expect(motifFor('a', { timbre: 'marimba', notes: [4.6, Number.NaN] }).notes).toEqual([5, 0]);
  });
});

describe('音の名前と高さ', () => {
  it('0 は C4、半音ごとに上がり、24 は C6', () => {
    expect(MOTIF_NOTES).toHaveLength(25);
    expect(noteName(0)).toBe('C4');
    expect(noteName(1)).toBe('C♯4');
    expect(noteName(9)).toBe('A4');
    expect(noteName(12)).toBe('C5');
    expect(noteName(24)).toBe('C6');
    expect(new Set(MOTIF_NOTES.map(noteName)).size).toBe(25);
  });

  it('A4 は 440 Hz、1オクターブ上は2倍', () => {
    expect(noteFrequency(9)).toBeCloseTo(440, 0);
    expect(noteFrequency(12)).toBeCloseTo(noteFrequency(0) * 2, 6);
  });
});
