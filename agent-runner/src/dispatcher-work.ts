// Dispatcher が受けた run・image・login 要求の仕事（要求の振り分けは dispatcher.ts）。
// どれもバックエンドの CLI を使うので、CLI の更新中は終わるまで待ってから始める（cli-updates.ts）。

import { enforceableRequest, type BackendAdapter, type ImageRequest, type RunRequest } from './backends/types.ts';
import type { CliUpdates, WaitForUpdate } from './cli-updates.ts';
import type { Work } from './dispatcher-jobs.ts';
import { runContext } from './dispatcher-run-context.ts';
import { prepareRunWorkspace, validateImageWorkspace } from './dispatcher-workspace.ts';
import type { JobTimeBudget } from './job-time-budget.ts';
import type { OperationApprovals } from './operation-approvals.ts';
import type { RunnerEvent } from './protocol.ts';
import { t } from './texts/index.ts';

export interface WorkTools {
  updates: CliUpdates;
  approvals: OperationApprovals;
  send: (event: RunnerEvent) => void;
}

/** 更新を待つ間は、途中経過に出し、実行時間に数えない */
function waiting(
  { send }: WorkTools,
  id: string,
  isCurrent: () => boolean,
  budget: JobTimeBudget | undefined,
): WaitForUpdate {
  return (pending) => {
    if (isCurrent()) send({ type: 'activity', id, detail: t('waitingForUpdate') });
    return budget ? budget.pauseFor(pending) : pending();
  };
}

export function runWork(tools: WorkTools, request: RunRequest, adapter: BackendAdapter): Work {
  const { id, backend } = request;
  return (signal, isCurrent, budget) =>
    tools.updates.use(backend, signal, waiting(tools, id, isCurrent, budget), async () => {
      const run = enforceableRequest(request, adapter.info());
      if (request.prepareWorkspace) {
        await prepareRunWorkspace(request, signal);
        signal.throwIfAborted();
      }
      const context = runContext(id, signal, isCurrent, tools.send, tools.approvals, budget);
      try {
        return await adapter.run(run, context);
      } finally {
        tools.approvals.cancelRun(id);
      }
    });
}

/** 画像を描く。PNG を output に書いたら text は空 */
export function imageWork(tools: WorkTools, request: ImageRequest, image: NonNullable<BackendAdapter['image']>): Work {
  const { id, backend } = request;
  return (signal, isCurrent, budget) =>
    tools.updates.use(backend, signal, waiting(tools, id, isCurrent, budget), async () => {
      const onActivity = (detail: string): void => {
        if (isCurrent()) tools.send({ type: 'activity', id, detail });
      };
      await validateImageWorkspace(request, signal);
      await image(request, { signal, onActivity });
      return '';
    });
}

/** ログインが終わったら（成否にかかわらず）状態を確かめ直してから終端イベントを送る */
export function loginWork(
  tools: WorkTools,
  { id, backend }: { id: string; backend: string },
  login: NonNullable<BackendAdapter['login']>,
  refresh: (backend: string) => Promise<void>,
): Work {
  return (signal, isCurrent, budget) =>
    tools.updates.use(backend, signal, waiting(tools, id, isCurrent, budget), async () => {
      try {
        await login({ signal });
        return '';
      } finally {
        await refresh(backend);
      }
    });
}
