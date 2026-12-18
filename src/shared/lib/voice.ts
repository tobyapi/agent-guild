import catalog from '@/shared/assets/skills/character-voice/references/catalog.json';
import type { Language, VoiceSettings } from '@/shared/types/domain';

export const VOICE_MODES = catalog.modes;
export const VOICE_GROUPS = ['structure', 'rhetoric', 'performance'] as const;
export const DEFAULT_VOICE: Readonly<VoiceSettings> = { styles: [] };

export type VoiceMode = (typeof VOICE_MODES)[number];
/** 一覧に出す文体の言葉（題・使いどころ・別名）の訳。欠けている項目は日本語のまま */
export type VoiceModeTexts = Readonly<Record<string, Partial<Pick<VoiceMode, 'title' | 'usage' | 'aliases'>>>>;

const REFERENCES = '/src/shared/assets/skills/character-voice/references';
// 題・使いどころ・別名の訳（日本語は catalog.json）。言語のファイルがなくても読めるように、あるものだけ集める
const MODE_TEXTS = import.meta.glob<VoiceModeTexts>(
  '/src/shared/assets/skills/character-voice/references/i18n/*.json',
  { eager: true, import: 'default' },
);
// 文体カード（ルールと例の Markdown）。数が多いので、開いたときにだけ読み込む
const MODE_CARDS = import.meta.glob<string>('/src/shared/assets/skills/character-voice/references/modes/**/*.md', {
  query: '?raw',
  import: 'default',
});
const localized = new Map<Language, readonly VoiceMode[]>();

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

/** 文体の題・使いどころ・別名を訳に置き換える（訳のない文体・項目は日本語のまま。id・分類・並びは変えない） */
export function localizeVoiceModes(texts: VoiceModeTexts | undefined): readonly VoiceMode[] {
  if (!texts) return VOICE_MODES;
  return VOICE_MODES.map((mode) => {
    const text = texts[mode.id];
    if (!text) return mode;
    return {
      ...mode,
      title: text.title ?? mode.title,
      usage: text.usage ?? mode.usage,
      aliases: text.aliases ?? mode.aliases,
    };
  });
}

/** その言語での文体の一覧（同じ言語なら同じ配列を返す） */
export function voiceModesIn(language: Language): readonly VoiceMode[] {
  const known = localized.get(language);
  if (known) return known;
  const modes = localizeVoiceModes(MODE_TEXTS[`${REFERENCES}/i18n/${language}.json`]);
  localized.set(language, modes);
  return modes;
}

/** 文体カード（ルールと例の Markdown）を読み込む。その言語のカードがなければ日本語、どちらもなければ null */
export async function loadVoiceCard(id: string, language: Language): Promise<string | null> {
  const load = MODE_CARDS[`${REFERENCES}/modes/${language}/${id}.md`] ?? MODE_CARDS[`${REFERENCES}/modes/${id}.md`];
  return load ? load() : null;
}
