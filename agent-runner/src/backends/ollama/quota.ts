// Ollama は手元の PC で動くので契約の利用枠はない（state: local）。応答の prompt_eval_count・eval_count を
// ランナーの起動から足し合わせて、使用量だけを示す（アプリを終えると 0 に戻る）。

import type { QuotaReading } from '../../protocol-quota.ts';
import { publishQuota } from '../../quota/hub.ts';
import { emptyReading } from '../../quota/units.ts';

const ID = 'ollama';
let inputTokens = 0;
let outputTokens = 0;
let observedAt = 0;

export function ollamaQuota(now = Date.now()): QuotaReading {
  return {
    ...emptyReading(ID, `${ID}:local`, 'local', '', observedAt || now),
    tokens: { scope: 'since_start', inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
  };
}

/** 1回の応答のトークン数を足して送る（どちらも分からない応答は数えない） */
export function addOllamaTokens(input: number | undefined, output: number | undefined, now = Date.now()): void {
  if (input === undefined && output === undefined) return;
  inputTokens += input ?? 0;
  outputTokens += output ?? 0;
  observedAt = now;
  publishQuota(ollamaQuota(now));
}

/** テスト用: 数え直す */
export function resetOllamaQuota(): void {
  inputTokens = 0;
  outputTokens = 0;
  observedAt = 0;
}
