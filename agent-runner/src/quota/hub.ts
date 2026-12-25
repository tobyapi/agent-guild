// 実行中に届いた利用枠の知らせ（Claude の rate_limit_event・Codex の account/rateLimits/updated・Ollama のトークン数）を
// Dispatcher へ渡す。アダプタはここに publish するだけで、送信（quota イベント）は Dispatcher が行う。

import type { QuotaReading } from '../protocol-quota.ts';

type Listener = (reading: QuotaReading) => void;

let listener: Listener | null = null;

/** Dispatcher が1つだけ登録する（null で外す） */
export function setQuotaListener(next: Listener | null): void {
  listener = next;
}

export function publishQuota(reading: QuotaReading): void {
  listener?.(reading);
}
