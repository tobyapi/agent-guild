// CLI の更新（updateCli 要求）と、同じ CLI を使う仕事の排他。
// エージェントの実行はすべてこのプロセスを通るので、ここで見れば「使用中なら始めない」「更新中は待たせる」を取りこぼさない。
// 判定と登録は await をまたがずに行う（JavaScript は1本のスレッドなので、間にほかの要求は入らない）。

import type { BackendAdapter } from './backends/types.ts';
import type { CliUpdateResult } from './protocol-backend.ts';

export class CliUpdates {
  /** バックエンドごとの、CLI を使っている仕事の数 */
  readonly #using = new Map<string, number>();
  /** 更新中のバックエンドと、その終わり（失敗しても解決する） */
  readonly #updating = new Map<string, Promise<void>>();

  /** CLI を使う仕事。更新中なら終わるまで待ってから始める（待つ間は onWait を1回呼び、中断もできる） */
  async use<T>(backend: string, signal: AbortSignal, wait: WaitForUpdate, work: () => Promise<T>): Promise<T> {
    for (let ending = this.#updating.get(backend); ending; ending = this.#updating.get(backend)) {
      const pending = ending;
      await wait(() => untilAborted(pending, signal));
    }
    signal.throwIfAborted();
    this.#using.set(backend, (this.#using.get(backend) ?? 0) + 1);
    try {
      return await work();
    } finally {
      this.#using.set(backend, (this.#using.get(backend) ?? 1) - 1);
    }
  }

  /** 使用中・更新中なら始めずに busy。更新が終わったら（成否によらず）待っている仕事を通す */
  async run(backend: string, update: () => Promise<CliUpdateResult>): Promise<CliUpdateResult> {
    if ((this.#using.get(backend) ?? 0) > 0 || this.#updating.has(backend)) return { status: 'busy' };
    let finish = (): void => undefined;
    this.#updating.set(backend, new Promise<void>((resolve) => (finish = resolve)));
    try {
      return await update();
    } finally {
      this.#updating.delete(backend);
      finish();
    }
  }
}

/** 更新の終わりを待つ間のこと（知らせを出す・実行時間に数えない）を呼び出し側が足す */
export type WaitForUpdate = (pending: () => Promise<void>) => Promise<void>;

/** updateCli の仕事: 更新し、状態とモデルの一覧を確かめ直してから、結果を JSON で返す */
export function updateCliWork(
  updates: CliUpdates,
  backend: string,
  update: NonNullable<BackendAdapter['updateCli']>,
  refresh: (backend: string) => Promise<void>,
) {
  return async (signal: AbortSignal): Promise<string> => {
    let started = false;
    try {
      const result = await updates.run(backend, () => {
        started = true;
        return update({ signal });
      });
      return JSON.stringify(result);
    } finally {
      if (started) await refresh(backend);
    }
  };
}

function untilAborted(pending: Promise<void>, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = (): void => reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
    signal.addEventListener('abort', abort, { once: true });
    void pending.then(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    });
  });
}
