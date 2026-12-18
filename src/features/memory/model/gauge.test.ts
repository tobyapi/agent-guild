import { expect, it } from 'vitest';
import { card } from '../memory.test-support';
import { boardUsage, coreUsage, episodeUsage, readGauge } from './gauge';

it('reads the level of a gauge: calm below 80 %, near from 80 % and over past the limit', () => {
  expect(readGauge(400, 1000)).toEqual({ used: 400, limit: 1000, ratio: 0.4, level: 'ok' });
  expect(readGauge(800, 1000).level).toBe('near');
  expect(readGauge(1000, 1000)).toMatchObject({ ratio: 1, level: 'near' });
  expect(readGauge(1500, 1000)).toMatchObject({ ratio: 1, level: 'over' });
});

it('treats a zero limit as full only when something is used', () => {
  expect(readGauge(0, 0)).toMatchObject({ ratio: 0, level: 'ok' });
  expect(readGauge(5, 0)).toMatchObject({ ratio: 1, level: 'over' });
});

it('counts pinned memories as the global ones plus the largest channel (as the Rust budget does)', () => {
  const cards = [
    card({ id: 1, kind: 'core', chars: 100 }),
    card({ id: 2, kind: 'core', chars: 50, channelId: 'lobby' }),
    card({ id: 3, kind: 'core', chars: 30, channelId: 'lobby' }),
    card({ id: 4, kind: 'core', chars: 70, channelId: 'dev' }),
    card({ id: 5, kind: 'episode', chars: 500 }),
  ];
  expect(coreUsage(cards)).toBe(100 + 80);
  expect(coreUsage([card({ id: 1, kind: 'core', chars: 40 })])).toBe(40);
  expect(coreUsage([])).toBe(0);
});

it('counts active episodes only, and the whole board', () => {
  const cards = [
    card({ id: 1, chars: 100 }),
    card({ id: 2, chars: 60, channelId: 'lobby' }),
    card({ id: 3, chars: 999, archivedAt: 1 }),
    card({ id: 4, kind: 'core', chars: 999 }),
  ];
  expect(episodeUsage(cards)).toBe(160);
  expect(boardUsage([card({ id: 5, kind: 'board', chars: 30 }), card({ id: 6, kind: 'board', chars: 12 })])).toBe(42);
});
