import { describe, expect, it } from 'vitest';
import { REACTION_CHOICES } from '@/shared/lib/reactions';
import { HUMAN_ID } from '@/shared/types/domain';
import type { Reaction } from '@/shared/types/domain';
import { ownReaction, PICKER_COLUMNS, pickedReaction, pickerMove, QUICK_REACTIONS, visibleNote } from './reactions';

const agent = (emoji: string, note: string | null = null): Reaction => ({ actorId: 'agent-a', emoji, note });
const human = (emoji: string): Reaction => ({ actorId: HUMAN_ID, emoji, note: null });

describe('リアクションを付ける・外す', () => {
  it('ホバーで出す候補は、一覧の先頭から4つ', () => {
    expect(QUICK_REACTIONS).toEqual(REACTION_CHOICES.slice(0, 4));
  });

  it('自分のリアクションだけを読む（エージェントの札は数えない）', () => {
    expect(ownReaction(undefined)).toBeNull();
    expect(ownReaction([agent('👀')])).toBeNull();
    expect(ownReaction([agent('👀'), human('🎉')])).toBe('🎉');
  });

  it('同じ絵文字をもう一度選べば外し（null）、違えば付け替える', () => {
    expect(pickedReaction(null, '👍')).toBe('👍');
    expect(pickedReaction('👍', '👍')).toBeNull();
    expect(pickedReaction('👍', '🎉')).toBe('🎉');
  });
});

describe('visibleNote', () => {
  it('空・空白だけの一言は出さない', () => {
    expect(visibleNote(null)).toBeNull();
    expect(visibleNote('   ')).toBeNull();
  });

  it('短い一言は前後の空白を除いてそのまま見せる', () => {
    expect(visibleNote(' ログ確認済み ')).toBe('ログ確認済み');
    expect(visibleNote('あ'.repeat(24))).toBe('あ'.repeat(24));
  });

  it('長い一言は文字単位で切り詰め、末尾を … 1文字にする（絵文字を割らない）', () => {
    expect(visibleNote('あ'.repeat(30))).toBe(`${'あ'.repeat(23)}…`);
    const shown = visibleNote('🎉'.repeat(30)) ?? '';
    expect(Array.from(shown)).toHaveLength(24);
    expect(shown).toBe(`${'🎉'.repeat(23)}…`);
  });
});

describe('pickerMove（候補の升目）', () => {
  const count = REACTION_CHOICES.length;

  it('左右は1つずつ動き、端では止まる', () => {
    expect(pickerMove('ArrowRight', 0, count)).toBe(1);
    expect(pickerMove('ArrowLeft', 1, count)).toBe(0);
    expect(pickerMove('ArrowLeft', 0, count)).toBeNull();
    expect(pickerMove('ArrowRight', count - 1, count)).toBeNull();
  });

  it('上下は1段ずつ。最後の段が短ければ、下へは末尾まで', () => {
    expect(pickerMove('ArrowDown', 1, count)).toBe(1 + PICKER_COLUMNS);
    expect(pickerMove('ArrowUp', 1 + PICKER_COLUMNS, count)).toBe(1);
    expect(pickerMove('ArrowUp', 1, count)).toBeNull();
    expect(pickerMove('ArrowDown', PICKER_COLUMNS - 1, count)).toBe(count - 1);
    expect(pickerMove('ArrowDown', count - 1, count)).toBeNull();
  });

  it('Home・End は先頭と末尾。ほかのキーと動かないときは null', () => {
    expect(pickerMove('Home', 5, count)).toBe(0);
    expect(pickerMove('End', 0, count)).toBe(count - 1);
    expect(pickerMove('Home', 0, count)).toBeNull();
    expect(pickerMove('Enter', 3, count)).toBeNull();
  });
});
