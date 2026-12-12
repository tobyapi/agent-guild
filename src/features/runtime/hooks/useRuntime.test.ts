// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { backendInfo } from '@/shared/lib/backends.test-support';
import {
  applyRuntimeSnapshot,
  currentActivityRevision,
  setActivity,
  useActivityStore,
  useRuntimeStore,
} from '../store';
import { useAgentActivity, useAnyoneWorking, useBackend, useChannelActivities, useChannelQueue } from './useRuntime';

afterEach(() => {
  cleanup();
  useRuntimeStore.setState(useRuntimeStore.getInitialState());
  useActivityStore.setState(useActivityStore.getInitialState());
});

it('活動の通知では発言のバックエンドを検索し直さず、再取得で変わった状態は表示する', () => {
  const backend = backendInfo({ id: 'grok' });
  const backends = [backend];
  const find = vi.spyOn(backends, 'find');
  useRuntimeStore.setState({ backends });
  const { result } = renderHook(() => useBackend('grok'));
  expect(result.current).toBe(backend);
  expect(find).toHaveBeenCalled();
  find.mockClear();
  const activity = { activities: [{ agentId: 'a', channelId: 'lobby', detail: '考え中…' }], queues: [] };
  act(() => setActivity(activity));
  expect(find).not.toHaveBeenCalled();
  const refreshed = backendInfo({ id: 'grok', status: 'needs_auth' });
  act(() =>
    applyRuntimeSnapshot(
      { runtime: { state: 'ready', message: '' }, backends: [refreshed], activity },
      currentActivityRevision(),
    ),
  );
  expect(result.current).toBe(refreshed);
});

it('活動の開始・別室の更新・終了を、全体、部屋、担当者別に読み分ける', () => {
  const { result } = renderHook(() => ({
    working: useAnyoneWorking(),
    activities: useChannelActivities('lobby'),
    queue: useChannelQueue('lobby'),
    agent: useAgentActivity('a'),
  }));
  const idle = { working: false, activities: [], queue: undefined, agent: undefined };
  expect(result.current).toEqual(idle);
  const agent = { agentId: 'a', channelId: 'lobby', detail: '考え中…' };
  const queue = { channelId: 'lobby', running: 1, pending: 2 };
  act(() => setActivity({ activities: [agent], queues: [queue] }));
  const here = result.current;
  expect(here).toEqual({ working: true, activities: [agent], queue, agent });
  const other = { ...agent, agentId: 'b', channelId: 'other' };
  act(() => setActivity({ activities: [other, agent], queues: [{ ...queue, channelId: 'other' }, queue] }));
  expect(result.current).toBe(here);
  act(() => setActivity({ activities: [other], queues: [] }));
  expect(result.current).toEqual({ ...idle, working: true });
  act(() => setActivity({ activities: [], queues: [] }));
  expect(result.current).toEqual(idle);
});
