// 発言者スポットライト連動のフック: 開いているチャンネルの動作から、マスコットの位置に映す仲間と段階を決める。
// 段階の決め方は spotlight.ts（純粋な関数）。ここは時刻と、見送った切り替え・余韻の終わりを待つタイマーを受け持つ。
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AgentActivity } from '@/shared/types/domain';
import { SPOTLIGHT_IDLE, stepSpotlight } from './spotlight';
import type { SpotlightState, SpotlightView } from './spotlight';
import { afterglowExpression } from './spotlightSpeech';

type Activity = Pick<AgentActivity, 'agentId' | 'detail'>;

export interface SpotlightMachine {
  /** チャンネルの動作が変わったとき（チャンネルが替わったら待機からやり直す）。afterglow は完了の余韻を見せるか */
  update: (channelId: string, activities: readonly Activity[], afterglow: boolean) => void;
  subscribe: (listener: () => void) => () => void;
  /** 映している仲間（null は待機 = いつものマスコット） */
  view: () => SpotlightView | null;
  /** 待っているタイマーを止める */
  dispose: () => void;
}

/** タイマーつきの進め方。最初の動作をすぐ映せるように、作るときに1回進める（待機からはタイマーを使わない） */
export function createSpotlightMachine(
  channelId: string,
  activities: readonly Activity[],
  afterglow: boolean,
): SpotlightMachine {
  let channel: string | null = null;
  let state: SpotlightState = SPOTLIGHT_IDLE;
  let input = { activities, afterglow };
  /** 動きはじめを見た時刻（余韻の表情には、そのあとの発言だけを使う） */
  const startedAt = new Map<string, number>();
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
  };
  const show = (next: SpotlightState) => {
    if (next === state) return;
    state = next;
    listeners.forEach((listener) => listener());
  };
  const afterglowOf = (agentId: string) =>
    afterglowExpression(agentId, channel ?? '', startedAt.get(agentId) ?? Number.NEGATIVE_INFINITY);

  function run(): void {
    stop();
    const now = Date.now();
    const step = stepSpotlight(state, { ...input, now, afterglowOf });
    if (step.wakeAt !== null) timer = setTimeout(run, Math.max(0, step.wakeAt - now));
    show(step.state);
  }

  const machine: SpotlightMachine = {
    update: (nextChannel, nextActivities, nextAfterglow) => {
      if (nextChannel !== channel) {
        stop();
        startedAt.clear();
        channel = nextChannel;
        show(SPOTLIGHT_IDLE);
      }
      const now = Date.now();
      const active = new Set(nextActivities.map(({ agentId }) => agentId));
      active.forEach((agentId) => startedAt.set(agentId, startedAt.get(agentId) ?? now));
      input = { activities: nextActivities, afterglow: nextAfterglow };
      run();
      // 終えた仲間の「動きはじめ」は、余韻の表情を決めたあとで忘れる
      [...startedAt.keys()].filter((agentId) => !active.has(agentId)).forEach((agentId) => startedAt.delete(agentId));
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    view: () => state.view,
    dispose: stop,
  };
  machine.update(channelId, activities, afterglow);
  return machine;
}

/**
 * 開いているチャンネルで映す仲間（null は待機）。activities はそのチャンネルの動作（動きはじめた順）。
 * afterglow は完了の余韻を見せるか（表現の豊かさが静寂なら見せない）。外すとタイマーも止める
 */
export function useSpotlight(
  channelId: string,
  activities: readonly Activity[],
  afterglow: boolean,
): SpotlightView | null {
  const [machine] = useState(() => createSpotlightMachine(channelId, activities, afterglow));
  useEffect(() => {
    machine.update(channelId, activities, afterglow);
  }, [machine, channelId, activities, afterglow]);
  useEffect(() => machine.dispose, [machine]);
  return useSyncExternalStore(machine.subscribe, machine.view);
}
