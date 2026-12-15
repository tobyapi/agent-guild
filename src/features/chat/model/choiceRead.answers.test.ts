import { expect, it } from 'vitest';
import { createAnswerSelector, findAnswers } from './choiceRead';
import { humanMessage, message, SAMPLE_LABELS } from './choiceFixtures.test-support';

it('AI の追記だけなら旧形式の回答を再利用し、人間の返事・過去の追加・本文の差し替えで再判定する', () => {
  const name = () => 'ハル';
  const select = createAnswerSelector(name, Infinity);
  const first = message();
  const reply = humanMessage('@ハル ' + SAMPLE_LABELS[0]);
  const second = message();
  const next = humanMessage('@ハル ' + SAMPLE_LABELS[2]);
  const end = message({ content: '続き' });
  const original = select([first, reply]);
  expect([...original]).toEqual([[first.id, 0]]);
  expect(select([first, reply, second])).toBe(original);
  const both = select([first, reply, second, next, end]);
  expect([...both]).toEqual([
    [second.id, 2],
    [first.id, 0],
  ]);
  expect([...original]).toEqual([[first.id, 0]]);
  for (const log of [
    [reply, second, next],
    [first, reply, second, next],
    [first, { ...reply, content: '別の返事' }, second, next, end],
    [first, reply, second, next, end],
    [],
  ]) {
    expect(select(log)).toEqual(findAnswers(log, name));
  }
  expect(createAnswerSelector(name, reply.createdAt)([first, reply]).size).toBe(0);
  expect(createAnswerSelector(() => '別名', Infinity)([first, reply]).get(first.id)).toBeNull();
});
