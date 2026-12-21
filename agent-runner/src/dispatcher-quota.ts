// quota 要求と、実行中に届いた利用枠の知らせを quota イベントにする（Dispatcher から使う）。

import type { BackendRegistry } from './backends/registry.ts';
import type { RunnerEvent } from './protocol.ts';
import { setQuotaListener } from './quota/hub.ts';
import { readQuotas } from './quota/read.ts';

type Send = (event: RunnerEvent) => void;

/** 実行中の知らせを1件ずつ送る。isOpen が false の間（shutdown 後）は送らない */
export function forwardLiveQuotas(send: Send, isOpen: () => boolean): void {
  setQuotaListener((reading) => {
    if (isOpen()) send({ type: 'quota', readings: [reading] });
  });
}

/** 利用枠を読み直して quota イベントを送り、result（text は空）で終える */
export function quotaWork(registry: BackendRegistry, send: Send, isOpen: () => boolean) {
  return async (signal: AbortSignal): Promise<string> => {
    const readings = await readQuotas(registry.adapters(), signal);
    signal.throwIfAborted();
    if (isOpen()) send({ type: 'quota', readings });
    return '';
  };
}
