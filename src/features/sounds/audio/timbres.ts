// モチーフの音色（Web Audio で合成する。音のファイルは持たない）。音色は倍音の並び（基音に対する倍率・減衰・大きさ）で表す。
// どれも1音 0.8 秒未満で、大きさは控えめにし、耳に痛い高音（高すぎる倍音）は鳴らさない。
import { noteFrequency } from '../model/motif';
import type { MotifTimbre, ResolvedMotif } from '../model/motif';
import type { Tone } from './voices';

/** 音色を作る倍音の1つ */
export interface Overtone {
  type: OscillatorType;
  /** 基音に対する周波数の倍率 */
  ratio: number;
  /** 減衰して消えるまで（秒） */
  decay: number;
  /** 相対の大きさ 0〜1 */
  gain: number;
  /** 指定すると、この倍率だけ高い音から鳴りはじめて、すぐ本来の高さに落ち着く（弦をはじいた直後の揺れ） */
  pluck?: number;
}

export const TIMBRES: Readonly<Record<MotifTimbre, readonly Overtone[]>> = {
  // マリンバ: 丸い基音と、打った瞬間だけ聞こえる4倍音（木の板の響き）
  marimba: [
    { type: 'sine', ratio: 1, decay: 0.5, gain: 0.7 },
    { type: 'sine', ratio: 4, decay: 0.1, gain: 0.14 },
  ],
  // ベル: 基音と金属的な倍音（非整数倍）。いちばん長く響く
  bell: [
    { type: 'sine', ratio: 1, decay: 0.78, gain: 0.5 },
    { type: 'sine', ratio: 2.76, decay: 0.4, gain: 0.14 },
    { type: 'sine', ratio: 5.4, decay: 0.18, gain: 0.04 },
  ],
  // ピッツィカート: 弦をはじいた音。わずかに高く鳴りはじめてすぐ落ち着き、倍音は早く消える
  pizzicato: [
    { type: 'triangle', ratio: 1, decay: 0.32, gain: 0.7, pluck: 1.02 },
    { type: 'sine', ratio: 2, decay: 0.16, gain: 0.16 },
    { type: 'sine', ratio: 3, decay: 0.08, gain: 0.06 },
  ],
  // 木琴: マリンバより硬く短い。3倍音が効いた乾いた音
  xylophone: [
    { type: 'sine', ratio: 1, decay: 0.26, gain: 0.62 },
    { type: 'sine', ratio: 3, decay: 0.12, gain: 0.2 },
  ],
};

/** 1音目が鳴ってから2音目が鳴るまで（秒） */
export const NOTE_GAP_S = 0.16;
/** これより高い倍音は鳴らさない（Hz） */
export const MAX_OVERTONE_HZ = 4200;
const PLUCK_SETTLE_S = 0.04;

function noteTones(timbre: MotifTimbre, step: number, at: number): Tone[] {
  const base = noteFrequency(step);
  return TIMBRES[timbre]
    .filter((overtone) => base * overtone.ratio <= MAX_OVERTONE_HZ)
    .map(({ type, ratio, decay, gain, pluck }) => {
      const freq = base * ratio;
      if (pluck === undefined) return { type, freq, at, decay, gain };
      return { type, freq: freq * pluck, endFreq: freq, glide: PLUCK_SETTLE_S, at, decay, gain };
    });
}

/** モチーフを鳴らす音の並び（1音目のあと、少し遅れて2音目） */
export function motifTones(motif: ResolvedMotif): Tone[] {
  return [...noteTones(motif.timbre, motif.notes[0], 0), ...noteTones(motif.timbre, motif.notes[1], NOTE_GAP_S)];
}
