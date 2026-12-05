// この端末で閉じた質問と、旧版由来の回答を判定する境界。
export const CHOICE_QUEUE_STORAGE_KEY = 'agent-guild.choice-queue.v1';

export interface ChoiceQueuePreferences {
  legacyBeforeMs: number;
  closed: ReadonlySet<string>;
}

export function readChoiceQueuePreferences(now = Date.now()): ChoiceQueuePreferences {
  try {
    const raw = localStorage.getItem(CHOICE_QUEUE_STORAGE_KEY);
    const parsed = JSON.parse(raw ?? 'null') as Partial<{ legacyBeforeMs: number; closed: unknown[] }> | null;
    if (typeof parsed?.legacyBeforeMs === 'number' && Number.isSafeInteger(parsed.legacyBeforeMs)) {
      const ids = Array.isArray(parsed.closed) ? parsed.closed.filter((id) => typeof id === 'string') : [];
      return { legacyBeforeMs: parsed.legacyBeforeMs, closed: new Set(ids) };
    }
  } catch {
    // 最初に読み込める形式で初期化する。
  }
  return { legacyBeforeMs: now, closed: new Set() };
}

export function writeChoiceQueuePreferences(preferences: ChoiceQueuePreferences): void {
  localStorage.setItem(
    CHOICE_QUEUE_STORAGE_KEY,
    JSON.stringify({
      legacyBeforeMs: preferences.legacyBeforeMs,
      closed: [...preferences.closed],
    }),
  );
}
