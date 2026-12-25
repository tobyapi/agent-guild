// 実行環境の状態: ランナー（Snapshot.runtime）・バックエンド（Snapshot.backends）・実行状況（ActivityState）。
import { create } from 'zustand';
import { notifyInfo } from '@/shared/ui';
import type { ActivityState, BackendInfo, RuntimeStatus, Snapshot } from '@/shared/types/domain';
import { runtimeApi } from './api';
import { applyQuotas } from './quotaStore';
import { t } from './i18n';

interface RuntimeStoreState {
  runtime: RuntimeStatus;
  backends: BackendInfo[];
  /** 「再確認」の結果を取得するまで */
  checkingBackends: boolean;
  /** 起動を待っているバックエンド（［起動］を押してから、使えるようになるまで） */
  startingBackend: string | null;
  /** ログイン中のバックエンド（［ログイン］を押してから、窓が閉じるまで） */
  loggingIn: string | null;
}

export const useRuntimeStore = create<RuntimeStoreState>()(() => ({
  runtime: { state: 'starting', message: '' },
  backends: [],
  checkingBackends: false,
  startingBackend: null,
  loggingIn: null,
}));

interface ActivityStoreState {
  activity: ActivityState;
  /** activity-changed を受け取るたびに増える。スナップショットの反映では増やさない。 */
  activityRevision: number;
}

// 頻繁な活動の更新で、発言の見出しごとにバックエンドを検索し直さないよう購読を分ける。
export const useActivityStore = create<ActivityStoreState>()(() => ({
  activity: { activities: [], queues: [] },
  activityRevision: 0,
}));

export function currentActivityRevision(): number {
  return useActivityStore.getState().activityRevision;
}

/**
 * スナップショットを反映する。取得を始めた時点（activityRevision）より後に activity-changed が届いていれば、
 * activity はそちらを残す。止まっていた実行環境が戻ったらトーストで知らせる。
 */
export function applyRuntimeSnapshot(
  snapshot: Pick<Snapshot, 'runtime' | 'backends' | 'activity'> & Partial<Pick<Snapshot, 'quotas'>>,
  activityRevision: number,
): void {
  if (snapshot.quotas) applyQuotas(snapshot.quotas);
  const previous = useRuntimeStore.getState();
  if (previous.runtime !== snapshot.runtime || previous.backends !== snapshot.backends) {
    useRuntimeStore.setState({ runtime: snapshot.runtime, backends: snapshot.backends });
  }
  const current = useActivityStore.getState();
  if (current.activityRevision === activityRevision && current.activity !== snapshot.activity) {
    useActivityStore.setState({ activity: snapshot.activity });
  }
  if (previous.runtime.state === 'unavailable' && snapshot.runtime.state === 'ready') {
    notifyInfo(t('runtimeReady'));
  }
}

export function setActivity(activity: ActivityState): void {
  useActivityStore.setState((state) => ({ activity, activityRevision: state.activityRevision + 1 }));
}

export async function refreshBackends(): Promise<void> {
  const { checkingBackends, startingBackend } = useRuntimeStore.getState();
  if (checkingBackends || startingBackend !== null) return;
  useRuntimeStore.setState({ checkingBackends: true });
  try {
    await runtimeApi.refreshBackends();
    await applyLatestBackendSnapshot();
    notifyInfo(t('recheckDone'));
  } finally {
    useRuntimeStore.setState({ checkingBackends: false });
  }
}

export async function startBackend(backendId: string): Promise<void> {
  const { checkingBackends, startingBackend } = useRuntimeStore.getState();
  if (checkingBackends || startingBackend !== null) return;
  useRuntimeStore.setState({ startingBackend: backendId });
  try {
    await runtimeApi.startBackend(backendId);
    await applyLatestBackendSnapshot();
  } finally {
    useRuntimeStore.setState({ startingBackend: null });
  }
}

export async function applyLatestBackendSnapshot(): Promise<void> {
  const revision = currentActivityRevision();
  const snapshot = await runtimeApi.snapshot();
  applyRuntimeSnapshot(snapshot, revision);
}

/** アプリからログインを始め、利用者が終える（窓が閉じる）まで待つ。ログインできなければ reject */
export async function loginBackend(backendId: string): Promise<void> {
  useRuntimeStore.setState({ loggingIn: backendId });
  try {
    await runtimeApi.loginBackend(backendId);
  } finally {
    useRuntimeStore.setState({ loggingIn: null });
  }
}

export async function restartApp(): Promise<void> {
  await runtimeApi.restartApp();
}
