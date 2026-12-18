import { expect, it } from 'vitest';
import { card } from '../memory.test-support';
import { lineAuthor, lineNeighbour } from './board';

const agents = [
  { id: 'hal', name: 'ハル', deletedAt: null },
  { id: 'gear', name: 'ギア', deletedAt: 1 },
];

it('names who wrote a line: you, an agent (also when deleted), or an agent that is gone', () => {
  expect(lineAuthor({ agentId: null }, agents)).toEqual({ type: 'you' });
  expect(lineAuthor({ agentId: 'hal' }, agents)).toEqual({ type: 'agent', name: 'ハル', deleted: false });
  expect(lineAuthor({ agentId: 'gear' }, agents)).toEqual({ type: 'agent', name: 'ギア', deleted: true });
  expect(lineAuthor({ agentId: 'ghost' }, agents)).toEqual({ type: 'unknown' });
});

it('finds the next line, or the previous one at the end', () => {
  const lines = [card({ id: 1 }), card({ id: 2 }), card({ id: 3 })];
  expect(lineNeighbour(lines, 2)?.id).toBe(3);
  expect(lineNeighbour(lines, 3)?.id).toBe(2);
  expect(lineNeighbour([card({ id: 1 })], 1)).toBeNull();
  expect(lineNeighbour(lines, 9)).toBeNull();
});
