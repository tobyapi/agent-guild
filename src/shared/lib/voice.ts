import catalog from '@/shared/assets/skills/character-voice/references/catalog.json';
import type { VoiceSettings } from '@/shared/types/domain';

export const VOICE_MODES = catalog.modes;
export const VOICE_GROUPS = ['structure', 'rhetoric', 'performance'] as const;
export const DEFAULT_VOICE: Readonly<VoiceSettings> = { styles: [] };

interface StoredVoice {
  mode?: unknown;
  intensity?: unknown;
  styles?: unknown;
}

/** 以前の指定を読み込み、使える文体を選んだ順に残す。組み立ては先頭の1つ。 */
export function normalizeVoice(voice?: StoredVoice): VoiceSettings {
  const { mode, styles: savedStyles } = voice ?? {};
  if (
    mode != null &&
    (typeof mode !== 'string' || !['fixed', '指定'].includes(mode.normalize('NFKC').trim().toLowerCase()))
  ) {
    return { styles: [] };
  }
  if (!Array.isArray(savedStyles) || !savedStyles.every((id) => typeof id === 'string')) return { styles: [] };

  const styles: string[] = [];
  let hasStructure = false;
  for (const saved of savedStyles) {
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
