import catalog from '@/shared/assets/skills/character-voice/references/catalog.json';
import type { VoiceSettings } from '@/shared/types/domain';

export const VOICE_MODES = catalog.modes;
export const DEFAULT_VOICE: Readonly<VoiceSettings> = { mode: 'auto', intensity: 'weak' };

export type VoiceMode = 'auto' | 'off' | 'fixed';
/** 保存できない理由（文体の値・指定の中身） */
export type VoiceProblem = 'invalid' | 'noStyles' | 'unknownStyle';

/** 編集画面で選べる保存値。旧値は読み込み側で自動へ移す。 */
export function resolveVoiceMode(value: string): VoiceMode | null {
  const key = value.normalize('NFKC').trim().toLowerCase();
  if (['auto', '自動'].includes(key)) return 'auto';
  if (['off', '通常', 'いつもの口調'].includes(key)) return 'off';
  if (['fixed', '指定'].includes(key)) return 'fixed';
  return null;
}

export function migrateStoredVoiceMode(value: string): VoiceMode {
  return resolveVoiceMode(value) ?? 'auto';
}

/** 指定の文体（カタログの id）。前後の空白を除き、重複は最初の位置だけ残す */
function cleanStyles(styles: readonly string[] | undefined): string[] {
  return [...new Set((styles ?? []).map((style) => style.trim()))];
}

/** 保存してよいか（Rust の normalize_voice と同じ規則） */
export function voiceProblem(voice: VoiceSettings): VoiceProblem | null {
  const mode = resolveVoiceMode(voice.mode);
  if (mode === null) return 'invalid';
  if (mode !== 'fixed') return null;
  const styles = cleanStyles(voice.styles);
  if (!styles.every((style) => VOICE_MODES.some((known) => known.id === style))) return 'unknownStyle';
  return styles.length === 0 ? 'noStyles' : null;
}

/** 保存する形にそろえる。指定なら文体の並びを残し、自動・いつもの口調では持たない */
export function normalizeVoice(voice: VoiceSettings): VoiceSettings {
  const mode = resolveVoiceMode(voice.mode) ?? voice.mode;
  const base = { mode, intensity: voice.intensity };
  return mode === 'fixed' ? { ...base, styles: cleanStyles(voice.styles) } : base;
}

/** 読み込み時の移行。正しい保存値はそのまま、旧番号・文体名・壊れた指定は自動へ移す（強度は保つ） */
export function migrateStoredVoice(voice: VoiceSettings | undefined): VoiceSettings {
  if (!voice) return { ...DEFAULT_VOICE };
  return voiceProblem(voice) === null ? normalizeVoice(voice) : { mode: 'auto', intensity: voice.intensity };
}
