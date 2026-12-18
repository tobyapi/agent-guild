import { describe, expect, it } from 'vitest';
import type { AgentActivity } from '@/shared/types/domain';
import { AFTERGLOW_MS, MIN_DWELL_MS, SPOTLIGHT_IDLE, stepSpotlight } from './spotlight';
import type { SpotlightInput, SpotlightState } from './spotlight';

type Activity = Pick<AgentActivity, 'agentId' | 'detail'>;

const thinking = (agentId: string): Activity => ({ agentId, detail: '考え中…' });
const working = (agentId: string): Activity => ({ agentId, detail: 'Web検索: Unity URP' });

/** 時刻 now に、そのとき動いている仲間を渡して1歩進める */
function step(state: SpotlightState, activities: Activity[], now: number, extra: Partial<SpotlightInput> = {}) {
  return stepSpotlight(state, { activities, now, ...extra });
}

describe('stepSpotlight（思案・実作業）', () => {
  it('待機からは、動きはじめた仲間をすぐ思案の顔で映す（だれもいなければ待機のまま）', () => {
    expect(step(SPOTLIGHT_IDLE, [], 1000)).toEqual({ state: SPOTLIGHT_IDLE, wakeAt: null });
    const { state, wakeAt } = step(SPOTLIGHT_IDLE, [thinking('hal')], 1000);
    expect(state).toEqual({ view: { agentId: 'hal', phase: 'thinking', expression: 'thinking' }, since: 1000 });
    expect(wakeAt).toBeNull();
  });

  it('道具で作業しはじめたら集中の顔へ。ただし映してすぐには替えず、十分に見せてから替える', () => {
    const shown = step(SPOTLIGHT_IDLE, [thinking('hal')], 1000).state;
    const early = step(shown, [working('hal')], 1000 + MIN_DWELL_MS - 1);
    expect(early).toEqual({ state: shown, wakeAt: 1000 + MIN_DWELL_MS });
    const later = step(shown, [working('hal')], 1000 + MIN_DWELL_MS);
    expect(later.state.view).toEqual({ agentId: 'hal', phase: 'working', expression: 'focus' });
    expect(later.wakeAt).toBeNull();
  });

  it('何人も動いていれば、いちばん最近動きはじめた仲間を映し、同じ並びのあいだは替えない', () => {
    const both = [thinking('hal'), working('gear')];
    const shown = step(SPOTLIGHT_IDLE, both, 0).state;
    expect(shown.view).toEqual({ agentId: 'gear', phase: 'working', expression: 'focus' });
    expect(step(shown, both, 60_000)).toEqual({ state: shown, wakeAt: null });
  });

  it('映している最中にほかの仲間が動きはじめても、すぐには切り替えない（ちらつかせない）', () => {
    const shown = step(SPOTLIGHT_IDLE, [thinking('hal')], 0).state;
    const both = [thinking('hal'), thinking('gear')];
    expect(step(shown, both, 500)).toEqual({ state: shown, wakeAt: MIN_DWELL_MS });
    expect(step(shown, both, MIN_DWELL_MS).state.view?.agentId).toBe('gear');
  });

  it('映していない仲間が終えても、映している仲間はそのまま', () => {
    const shown = step(SPOTLIGHT_IDLE, [thinking('hal'), thinking('gear')], 0).state;
    expect(step(shown, [thinking('gear')], 100)).toEqual({ state: shown, wakeAt: null });
  });
});

describe('stepSpotlight（完了の余韻）', () => {
  it('映していた仲間が終えたら、すぐ余韻（喜び）を見せ、余韻のあいだはほかの仲間へ替えない', () => {
    const shown = step(SPOTLIGHT_IDLE, [working('hal')], 0).state;
    const done = step(shown, [thinking('gear')], 300);
    expect(done.state).toEqual({ view: { agentId: 'hal', phase: 'afterglow', expression: 'joy' }, since: 300 });
    expect(done.wakeAt).toBe(300 + AFTERGLOW_MS);
    expect(step(done.state, [thinking('gear')], 300 + AFTERGLOW_MS - 1)).toEqual({
      state: done.state,
      wakeAt: 300 + AFTERGLOW_MS,
    });
  });

  it('余韻が終わったら、そのとき動いている仲間か、待機へ戻る', () => {
    const shown = step(SPOTLIGHT_IDLE, [working('hal')], 0).state;
    const done = step(shown, [], 300).state;
    const end = 300 + AFTERGLOW_MS;
    expect(step(done, [thinking('gear')], end).state.view).toEqual({
      agentId: 'gear',
      phase: 'thinking',
      expression: 'thinking',
    });
    expect(step(done, [], end)).toEqual({ state: { view: null, since: end }, wakeAt: null });
  });

  it('余韻の表情は、その動作の発言の気分から決める（発言がなければ通常の顔）', () => {
    const shown = step(SPOTLIGHT_IDLE, [working('hal')], 0).state;
    const asked: string[] = [];
    const eureka = step(shown, [], 100, {
      afterglowOf: (agentId) => {
        asked.push(agentId);
        return 'eureka';
      },
    });
    expect(asked).toEqual(['hal']);
    expect(eureka.state.view?.expression).toBe('eureka');
    const silent = step(shown, [], 100, { afterglowOf: () => null });
    expect(silent.state.view).toEqual({ agentId: 'hal', phase: 'afterglow', expression: null });
  });

  it('余韻を見せない設定（静寂）なら、終えたらすぐ次の仲間か待機へ戻る', () => {
    const shown = step(SPOTLIGHT_IDLE, [working('hal')], 0).state;
    expect(step(shown, [], 100, { afterglow: false })).toEqual({ state: { view: null, since: 100 }, wakeAt: null });
    expect(step(shown, [thinking('gear')], 100, { afterglow: false }).state.view?.agentId).toBe('gear');
  });
});
