import { describe, expect, it } from 'vitest';
import { behaviorFixture } from './behaviorFixtures.test-support';
import { isReactionEmoji, REACTION_CHOICES, REACTION_EMOJIS } from './reactions';

interface Fixture {
  emojis: string[];
  cases: { name: string; emoji: string; allowed: boolean }[];
}

const fixture = behaviorFixture<Fixture>('reactions.json');

describe('リアクションの絵文字（contracts/behavior/reactions.json。正は Rust）', () => {
  it('一覧が Rust と同じ', () => {
    expect(REACTION_EMOJIS).toEqual(fixture.emojis);
  });

  it.each(fixture.cases)('$name', ({ emoji, allowed }) => {
    expect(isReactionEmoji(emoji)).toBe(allowed);
  });

  it('人間の候補は肌の色の違いを除いた一覧', () => {
    expect(REACTION_CHOICES).toHaveLength(13);
    expect(REACTION_CHOICES.every(isReactionEmoji)).toBe(true);
  });
});
