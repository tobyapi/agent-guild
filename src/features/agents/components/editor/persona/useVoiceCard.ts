import { useEffect, useState } from 'react';
import { loadVoiceCard } from '@/shared/lib/voice';
import type { Language } from '@/shared/types/domain';
import { parseVoiceCard } from '../../../model/voiceCard';
import type { CardBlock } from '../../../model/voiceCard';

export type VoiceCardState = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; blocks: CardBlock[] };

interface Loaded {
  /** どの言語のどの文体を読んだ結果か */
  key: string;
  /** 読めなければ null */
  blocks: CardBlock[] | null;
}

/** 文体カード（ルールと例）を読み込む。その言語のカードがなければ日本語のカード。言語を変えたら読み直す */
export function useVoiceCard(id: string, language: Language): VoiceCardState {
  const key = `${language}/${id}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    let current = true;
    loadVoiceCard(id, language).then(
      (markdown) => {
        if (current) setLoaded({ key, blocks: markdown === null ? null : parseVoiceCard(markdown) });
      },
      () => {
        if (current) setLoaded({ key, blocks: null });
      },
    );
    return () => {
      current = false;
    };
  }, [id, language, key]);
  if (loaded?.key !== key) return { state: 'loading' };
  return loaded.blocks ? { state: 'ready', blocks: loaded.blocks } : { state: 'failed' };
}
