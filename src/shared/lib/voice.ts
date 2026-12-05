import catalog from '@/shared/assets/skills/character-voice/references/catalog.json';
import type { VoiceSettings } from '@/shared/types/domain';

export const VOICE_MODES = catalog.modes;
export const VOICE_GROUPS = ['structure', 'rhetoric', 'performance'] as const;
export const DEFAULT_VOICE: Readonly<VoiceSettings> = { styles: [] };

interface StoredVoice {
  mode?: string;
  intensity?: unknown;
  styles?: readonly string[];
}

/** 以前の指定を読み込み、使える文体を選んだ順に残す。組み立ては先頭の1つ。 */
export function normalizeVoice(voice?: StoredVoice): VoiceSettings {
  const legacyMode = voice?.mode?.normalize('NFKC').trim().toLowerCase();
  if (legacyMode !== undefined && legacyMode !== 'fixed' && legacyMode !== '指定') return { styles: [] };

  const styles: string[] = [];
  let hasStructure = false;
  for (const saved of voice?.styles ?? []) {
    const id = saved.trim();
    const mode = VOICE_MODES.find((candidate) => candidate.id === id);
    if (!mode || styles.includes(id)) continue;
    if (mode.group === 'structure') {
      if (hasStructure) continue;
      hasStructure = true;
    }
    styles.push(id);
  }
  return { styles };
}
