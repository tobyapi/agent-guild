import { describe, expect, it } from 'vitest';
import { behaviorSummary } from './behavior';

describe('behaviorSummary', () => {
  it('自分から動くときだけ札を返す（役割のスイッチはチャンネルごとなので出さない）', () => {
    expect(behaviorSummary({ autonomyEnabled: true })).toEqual(['自分から動く']);
    expect(behaviorSummary({ autonomyEnabled: false })).toEqual([]);
  });
});
