// エージェントごとの音色（モチーフ）: 音色と2音。音色の名前とおまかせの決め方は画面の規約（バックエンドは保存するだけ）。
// 音は基準音（C4）からの半音数 0〜24 で持つ。おまかせは ID から決めるので、起動や端末が変わっても同じ音になる。
import { MOTIF_NOTE_MAX } from '@/shared/lib/persona';
import type { Motif } from '@/shared/types/domain';

/** 音色の名前（persona.motif.timbre に入る値） */
export const MOTIF_TIMBRES = ['marimba', 'bell', 'pizzicato', 'xylophone'] as const;
export type MotifTimbre = (typeof MOTIF_TIMBRES)[number];

/** そのまま鳴らせるモチーフ（音色は知っているもの。音は 0〜24 の整数） */
export interface ResolvedMotif {
  timbre: MotifTimbre;
  notes: [number, number];
}

/** 発言者の音色を決める材料（seed はエージェントの ID。motif は人格で決めた音色） */
export interface MotifSource {
  seed: string;
  motif: Motif | null;
}

/** 選べる音（半音ごと。0 = C4 〜 24 = C6） */
export const MOTIF_NOTES: readonly number[] = Array.from({ length: MOTIF_NOTE_MAX + 1 }, (_, step) => step);

/** おまかせで使う音（C のメジャーペンタトニックのうち G4〜G5 の1オクターブ。どの2音を選んでも濁らない） */
export const AUTO_NOTES = [7, 9, 12, 14, 16, 19] as const;

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const;
const BASE_OCTAVE = 4;
/** 基準音 C4 の周波数（Hz） */
const BASE_HZ = 261.63;

/** 音の名前（0 → C4、12 → C5） */
export function noteName(step: number): string {
  return `${NOTE_NAMES[step % NOTE_NAMES.length] ?? ''}${BASE_OCTAVE + Math.floor(step / NOTE_NAMES.length)}`;
}

/** 音の高さ（Hz） */
export function noteFrequency(step: number): number {
  return BASE_HZ * 2 ** (step / NOTE_NAMES.length);
}

export function isMotifTimbre(value: string): value is MotifTimbre {
  return MOTIF_TIMBRES.some((timbre) => timbre === value);
}

function clampNote(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MOTIF_NOTE_MAX, Math.max(0, Math.round(value)));
}

/** 文字列から決まる 32 ビットの値（FNV-1a のあと、下の桁までよく混ぜる） */
function hashSeed(seed: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

/** おまかせのモチーフ: seed から音色と2音を決める（2音目は必ず1音目と別の音） */
function autoMotif(seed: string): ResolvedMotif {
  const value = hashSeed(seed);
  const timbre = MOTIF_TIMBRES[value % MOTIF_TIMBRES.length] ?? MOTIF_TIMBRES[0];
  const rest = Math.floor(value / MOTIF_TIMBRES.length);
  const first = rest % AUTO_NOTES.length;
  const step = 1 + (Math.floor(rest / AUTO_NOTES.length) % (AUTO_NOTES.length - 1));
  const second = (first + step) % AUTO_NOTES.length;
  return { timbre, notes: [AUTO_NOTES[first] ?? AUTO_NOTES[0], AUTO_NOTES[second] ?? AUTO_NOTES[1]] };
}

/** 鳴らすモチーフ。決めてあって音色を知っていればそれを、なければ（知らない音色も）seed から決めたものを返す */
export function motifFor(seed: string, motif: Motif | null): ResolvedMotif {
  if (motif && isMotifTimbre(motif.timbre)) {
    return { timbre: motif.timbre, notes: [clampNote(motif.notes[0]), clampNote(motif.notes[1])] };
  }
  return autoMotif(seed);
}
