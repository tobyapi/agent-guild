import { describe, expect, it } from 'vitest';
import { newDraft } from './draft';
import { BACKENDS, TEMPLATES } from './fixtures.test-support';
import { gaugeKey, gaugeNumber, gaugeView } from './promptGauge';
import { draftToInput } from './validation';

describe('gaugeView', () => {
  it('人格の分とそれ以外を、上限に対する帯の幅にする', () => {
    expect(gaugeView({ used: 12_000, persona: 3_000, limit: 24_000 })).toEqual({
      state: 'ok',
      other: 9_000,
      otherPercent: 37.5,
      personaPercent: 12.5,
    });
  });

  it('上限の8割から知らせ、超えたら超過にする', () => {
    expect(gaugeView({ used: 19_199, persona: 0, limit: 24_000 }).state).toBe('ok');
    expect(gaugeView({ used: 19_200, persona: 0, limit: 24_000 }).state).toBe('warning');
    expect(gaugeView({ used: 24_000, persona: 0, limit: 24_000 }).state).toBe('warning');
    expect(gaugeView({ used: 24_001, persona: 0, limit: 24_000 }).state).toBe('over');
  });

  it('超えたときは帯いっぱいに収め、内訳の比を保つ', () => {
    const view = gaugeView({ used: 48_000, persona: 12_000, limit: 24_000 });
    expect(view).toMatchObject({ state: 'over', otherPercent: 75, personaPercent: 25 });
  });

  it('おかしな値でも帯からはみ出さない', () => {
    const view = gaugeView({ used: 100, persona: 500, limit: 0 });
    expect(view.otherPercent + view.personaPercent).toBeLessThanOrEqual(100);
    expect(view.other).toBe(0);
    expect(gaugeView({ used: -5, persona: -1, limit: 24_000 })).toMatchObject({ other: 0, personaPercent: 0 });
  });
});

describe('gaugeKey', () => {
  const draft = { ...newDraft(TEMPLATES[0], BACKENDS, 0), name: 'ミライ' };
  const key = (overrides: Partial<typeof draft>, agentId: string | null = null) =>
    gaugeKey(draftToInput({ ...draft, ...overrides }, BACKENDS), agentId);

  it('プロンプトに出ない見た目・音色・自発活動の設定を変えても同じ鍵のまま', () => {
    expect(key({ avatar: '🦊', color: '#123456', frame: 'oak' })).toBe(key({}));
    const motif = { timbre: 'bell', notes: [3, 7] as [number, number] };
    expect(key({ persona: { ...draft.persona, motif } })).toBe(key({}));
    expect(key({ autonomyEnabled: true, autonomyIntervalMin: '15', autonomyMode: 'consolidate' })).toBe(key({}));
  });

  it('人格・名前・編集中のエージェントが変わると鍵が変わる', () => {
    expect(key({ name: 'ルナ' })).not.toBe(key({}));
    expect(key({ voice: { styles: ['mivg'] } })).not.toBe(key({}));
    expect(key({ persona: { ...draft.persona, instructions: '結論から書く' } })).not.toBe(key({}));
    expect(key({}, 'a1')).not.toBe(key({}));
  });
});

it('文字数は3桁ごとに区切る', () => {
  expect(gaugeNumber(24_000)).toBe('24,000');
  expect(gaugeNumber(840)).toBe('840');
});
