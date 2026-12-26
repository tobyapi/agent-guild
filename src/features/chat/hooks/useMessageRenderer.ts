import { useMemo } from 'react';
import { useAllAgents, useTemplates } from '@/features/agents';
import { useProfile } from '@/features/profile';
import { currentLanguage, useLanguage } from '@/shared/i18n';
import type { Channel, Language } from '@/shared/types/domain';
import { mentionChipTargets } from '../model/chipTargets';
import { createMarkdownRenderer, type ChipTarget } from '../model/markdown';
import { sanitizeHtml } from '../model/sanitize';

// HTML とパス抽出は別々に上限を設ける。キーを含む UTF-16 換算の容量と、小さい項目の件数を制限。
export function createRenderCache<T>(limit: number, size: (value: T) => number | null) {
  const entries = new Map<string, { value: T; bytes: number }>();
  let used = 0;
  return (key: string, compute: () => T): T => {
    const hit = entries.get(key);
    if (hit) {
      entries.delete(key);
      entries.set(key, hit);
      return hit.value;
    }

    const value = compute();
    const length = size(value);
    if (length === null) return value;
    const bytes = 2 * (key.length + length);
    if (bytes > limit) return value;
    for (const [old, entry] of entries) {
      if (entries.size < 1024 && used + bytes <= limit) break;
      entries.delete(old);
      used -= entry.bytes;
    }
    entries.set(key, { value, bytes });
    used += bytes;
    return value;
  };
}

function sameTargets(a: ChipTarget[], b: ChipTarget[]): boolean {
  return (
    a.length === b.length &&
    a.every((target, index) => {
      const other = b[index];
      return (
        other &&
        target.id === other.id &&
        target.name === other.name &&
        target.kind === other.kind &&
        target.accent === other.accent
      );
    })
  );
}

type Renderer = (content: string) => string;
let last: { language: Language; targets: ChipTarget[]; render: Renderer } | undefined;

function rendererFor(language: Language, targets: ChipTarget[]): Renderer {
  if (last?.language === language && sameTargets(last.targets, targets)) return last.render;

  const markdown = createMarkdownRenderer(targets);
  // 言語とチップの表示値ごとに本文の LRU を入れ替える。SVG や固有 ID は各 MessageBody の useMemo にだけ保持。
  const cached = createRenderCache<string>(4 * 1024 * 1024, (html) =>
    /<svg\b|\sid\s*=/i.test(html) ? null : html.length,
  );
  const render = (content: string) => {
    const compute = () => sanitizeHtml(markdown(content));
    return currentLanguage() === language ? cached(content, compute) : compute();
  };
  last = { language, targets, render };
  return render;
}

/** そのチャンネルの本文を表示用の安全な HTML にする関数（メンションのチップの色は mentionChipTargets が役割から決める） */
export function useMessageRenderer({ roles }: Pick<Channel, 'roles'>): Renderer {
  const agents = useAllAgents();
  const templates = useTemplates();
  const me = useProfile();
  const language = useLanguage();
  return useMemo(
    () => rendererFor(language, mentionChipTargets(agents, templates, { roles }, { name: me.name })),
    [agents, templates, roles, me.name, language],
  );
}
