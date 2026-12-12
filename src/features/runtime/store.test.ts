import { beforeEach, expect, it, vi } from 'vitest';
import type { ActivityState, Snapshot } from '@/shared/types/domain';
import { notifyInfo } from '@/shared/ui';
import { runtimeApi } from './api';
import {
  applyRuntimeSnapshot,
  currentActivityRevision,
  refreshBackends,
  setActivity,
  useActivityStore,
  useRuntimeStore,
} from './store';

vi.mock('./api', () => ({ runtimeApi: { refreshBackends: vi.fn(), snapshot: vi.fn() } }));
vi.mock('@/shared/ui', () => ({ notifyInfo: vi.fn() }));

const snapshot = {
  runtime: { state: 'ready', message: '' },
  backends: [{ id: 'grok', status: 'ready', statusMessage: 'APIキーとCLIを確認済み' }],
  activity: { activities: [], queues: [] },
} as unknown as Snapshot;

const working: ActivityState = {
  activities: [{ agentId: 'a', channelId: 'lobby', detail: '考え中…' }],
  queues: [{ channelId: 'lobby', running: 1, pending: 2 }],
};

beforeEach(() => {
  vi.clearAllMocks();
  useRuntimeStore.setState(useRuntimeStore.getInitialState());
  useActivityStore.setState(useActivityStore.getInitialState());
  vi.mocked(runtimeApi.snapshot).mockResolvedValue(snapshot);
});

it('活動だけの変更は実行環境の購読に通知せず、同じ活動の再通知でも版を進める', () => {
  applyRuntimeSnapshot(snapshot, 0);
  const changed = vi.fn();
  const unsubscribe = useRuntimeStore.subscribe(changed);
  try {
    applyRuntimeSnapshot({ ...snapshot, activity: working }, 0);
    expect(useActivityStore.getState()).toEqual({ activity: working, activityRevision: 0 });
    setActivity(working);
    setActivity(working);
    expect(currentActivityRevision()).toBe(2);
    expect(changed).not.toHaveBeenCalled();
  } finally {
    unsubscribe();
  }
});

it('再確認の取得中に届いた活動と待ち行列を残し、次の取得では最新の活動を反映する', async () => {
  vi.mocked(runtimeApi.refreshBackends).mockResolvedValue(null);
  vi.mocked(runtimeApi.snapshot).mockImplementationOnce(() => {
    setActivity(working);
    return Promise.resolve(snapshot);
  });
  await refreshBackends();
  expect(useRuntimeStore.getState()).toMatchObject({ checkingBackends: false, backends: snapshot.backends });
  expect(useActivityStore.getState()).toEqual({ activity: working, activityRevision: 1 });
  await refreshBackends();
  expect(useActivityStore.getState()).toEqual({ activity: snapshot.activity, activityRevision: 1 });
});

it('古い取得結果でもランナーの復旧とバックエンドを反映し、復旧は一度だけ知らせる', () => {
  useRuntimeStore.setState({ runtime: { state: 'unavailable', message: '停止' } });
  const revision = currentActivityRevision();
  setActivity(working);
  applyRuntimeSnapshot(snapshot, revision);
  applyRuntimeSnapshot(snapshot, revision);
  expect(useRuntimeStore.getState()).toMatchObject({ runtime: snapshot.runtime, backends: snapshot.backends });
  expect(useActivityStore.getState().activity).toBe(working);
  expect(notifyInfo).toHaveBeenCalledExactlyOnceWith('実行環境の準備ができました');
});

it('keeps checking through unrelated state events and fetches the completed result', async () => {
  let complete!: () => void;
  vi.mocked(runtimeApi.refreshBackends).mockReturnValue(
    new Promise((resolve) => {
      complete = () => resolve(null);
    }),
  );
  const refresh = refreshBackends();
  expect(useRuntimeStore.getState().checkingBackends).toBe(true);
  applyRuntimeSnapshot({ ...snapshot, backends: [] }, 0);
  expect(useRuntimeStore.getState().checkingBackends).toBe(true);
  await refreshBackends();
  expect(runtimeApi.refreshBackends).toHaveBeenCalledTimes(1);
  expect(runtimeApi.snapshot).not.toHaveBeenCalled();
  complete();
  await refresh;
  expect(useRuntimeStore.getState()).toMatchObject({ checkingBackends: false, backends: snapshot.backends });
  expect(notifyInfo).toHaveBeenCalledWith(expect.stringContaining('再確認が完了'));
});

it.each(['send', 'snapshot'])('propagates %s failures and permits retry', async (stage) => {
  const error = new Error('再確認に失敗');
  vi.mocked(runtimeApi.refreshBackends).mockResolvedValue(null);
  if (stage === 'send') vi.mocked(runtimeApi.refreshBackends).mockRejectedValueOnce(error);
  else vi.mocked(runtimeApi.snapshot).mockRejectedValueOnce(error);
  await expect(refreshBackends()).rejects.toBe(error);
  expect(useRuntimeStore.getState().checkingBackends).toBe(false);
  expect(notifyInfo).not.toHaveBeenCalled();
  await refreshBackends();
  expect(useRuntimeStore.getState().backends).toEqual(snapshot.backends);
});
