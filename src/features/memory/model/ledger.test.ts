import { expect, it } from 'vitest';
import { card, DAY_MS } from '../memory.test-support';
import { ledgerSections, neighbourOf, scopeOf } from './ledger';

const ids = (cards: { id: number }[]) => cards.map((item) => item.id);

it('sorts pinned memories by importance then recency, episodes by recency and the archive by sinking time', () => {
  const sections = ledgerSections([
    card({ id: 1, kind: 'core', importance: 3 }),
    card({ id: 2, kind: 'core', importance: 5 }),
    card({ id: 3, kind: 'core', importance: 3 }),
    card({ id: 4 }),
    card({ id: 5 }),
    card({ id: 6, archivedAt: 10 * DAY_MS }),
    card({ id: 7, archivedAt: 20 * DAY_MS }),
    card({ id: 8, kind: 'board', agentId: null, channelId: 'lobby' }),
  ]);
  expect(ids(sections.core)).toEqual([2, 3, 1]);
  expect(ids(sections.episodes)).toEqual([5, 4]);
  expect(ids(sections.archived)).toEqual([7, 6]);
});

it('breaks ties of the same time by the newer id', () => {
  const sameTime = { createdAt: 1000 };
  const sections = ledgerSections([card({ id: 1, ...sameTime }), card({ id: 2, ...sameTime })]);
  expect(ids(sections.episodes)).toEqual([2, 1]);
});

it('finds the next row in the same section, or the previous one at the end', () => {
  const sections = ledgerSections([card({ id: 1 }), card({ id: 2 }), card({ id: 3, kind: 'core' })]);
  expect(neighbourOf(sections, 2)?.id).toBe(1);
  expect(neighbourOf(sections, 1)?.id).toBe(2);
  expect(neighbourOf(sections, 3)).toBeNull();
  expect(neighbourOf(sections, 99)).toBeNull();
});

it('reads the scope of a memory, and marks a channel that is gone as deleted', () => {
  const channels = [{ id: 'lobby', name: 'ロビー' }];
  expect(scopeOf({ channelId: null }, channels)).toEqual({ type: 'global' });
  expect(scopeOf({ channelId: 'lobby' }, channels)).toEqual({ type: 'channel', name: 'ロビー' });
  expect(scopeOf({ channelId: 'gone' }, channels)).toEqual({ type: 'deleted' });
});
