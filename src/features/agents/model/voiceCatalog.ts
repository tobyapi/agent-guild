// 会話の文体の一覧の探し方と、選んだ文体の題。純粋な関数。
import { normalizeName } from '@/shared/lib/names';
import type { VoiceMode } from '@/shared/lib/voice';
import type { VoiceSettings } from '@/shared/types/domain';

/** 検索: 空白で区切った語をすべて題・使いどころ・別名のどれかに含む文体（NFKC＋大文字小文字無視） */
export function searchVoiceModes(modes: readonly VoiceMode[], query: string): VoiceMode[] {
  const words = normalizeName(query)
    .split(/\s+/)
    .filter((word) => word !== '');
  if (words.length === 0) return [...modes];
  return modes.filter((mode) => {
    const haystack = normalizeName([mode.title, mode.usage, ...mode.aliases].join(' '));
    return words.every((word) => haystack.includes(word));
  });
}

/** 選んだ順の文体の題（一覧にない id は出さない） */
export function selectedVoiceTitles(value: VoiceSettings, modes: readonly VoiceMode[]): string[] {
  return value.styles.flatMap((id) => {
    const mode = modes.find((candidate) => candidate.id === id);
    return mode ? [mode.title] : [];
  });
}
