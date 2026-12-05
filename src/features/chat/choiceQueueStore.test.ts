// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MESSAGE_PAGE_MAX } from '@/shared/lib/limits';
import { chatApi } from './api';
import { readChoiceQueuePreferences } from './choiceQueuePersistence';
import {
  closeQueuedQuestion,
  loadChoiceQueue,
  pickedAnswer,
  summarizeQuestion,
  useChoiceQueueStore,
} from './choiceQueueStore';
import { humanMessage, message, SAMPLE_LABELS } from './model/choiceFixtures.test-support';

vi.mock('@/features/agents', () => ({ getAllAgents: () => [{ id: 'agent-a', name: '白竜2' }] }));

function restart() {
  useChoiceQueueStore.setState({
    ...readChoiceQueuePreferences(1000),
    status: 'idle',
    questions: new Map(),
    replies: new Map(),
    legacyAnswers: new Map(),
  });
}

beforeEach(() => {
  localStorage.clear();
  restart();
});
afterEach(() => vi.restoreAllMocks());

it('keeps the question before three long choice explanations in one list paragraph', () => {
  const question = 'どれで進める？';
  const list = ['A. 調査だけ', 'B. 設計まで', 'C. ここで止める']
    .map((label) => `- **${label}**: ${'説明'.repeat(35)}`)
    .join('\r\n');
  expect(summarizeQuestion([question, list].join('\r\n\r\n'))).toBe(question);
});

it('keeps whole list paragraphs after the question as long as they fit', () => {
  const question = 'どれで進める？';
  const first = 'A. 調査だけ';
  const second = 'B. 設計まで ' + '説明'.repeat(110);
  expect(summarizeQuestion([question, `- ${first}`, `- ${second}`].join('\n\n'))).toBe(`${question} ${first}`);
});

it('keeps the end of an overlong single paragraph with a leading ellipsis', () => {
  const tail = '📋'.repeat(219);
  expect(summarizeQuestion('長い前置き' + tail)).toBe(`…${tail}`);
});

it('keeps a paragraph of exactly 220 characters without an ellipsis', () => {
  const paragraph = '📋'.repeat(220);
  expect(summarizeQuestion(paragraph)).toBe(paragraph);
});

it('restores pending, answered and closed questions from storage even when the answer is on a different page', async () => {
  const old = message({ seq: 1 });
  const closed = message({ seq: 2 });
  const pending = message({ seq: 3 });
  const later = Array.from({ length: MESSAGE_PAGE_MAX - 1 }, (_, i) => ({
    ...humanMessage('別件'),
    seq: 4 + i,
    createdAt: 1001 + i,
  }));
  const reply = { ...humanMessage('@改名後 ' + SAMPLE_LABELS[1]), seq: 500, replyToId: old.id };
  const list = vi
    .spyOn(chatApi, 'choiceActivity')
    .mockImplementation((before) => Promise.resolve(before === null ? [...later, reply] : [old, closed, pending]));
  await loadChoiceQueue();
  expect(closeQueuedQuestion(closed.id)).toBe(true);

  restart();
  await loadChoiceQueue();
  const state = useChoiceQueueStore.getState();
  expect(list).toHaveBeenLastCalledWith(4, 1000, MESSAGE_PAGE_MAX);
  expect(state.questions.size).toBe(3);
  expect(state.closed.has(closed.id)).toBe(true);
  expect(pickedAnswer(state, state.questions.get(old.id)!)).toBe(1);
  expect(pickedAnswer(state, state.questions.get(pending.id)!)).toBeUndefined();
  expect(closeQueuedQuestion(old.id)).toBe(false);
});

it('infers exact legacy button replies only before the first-load boundary', async () => {
  const answered = message({ seq: 1, createdAt: 2 });
  const legacy = { ...humanMessage('@白竜2 ' + SAMPLE_LABELS[0]), seq: 2, createdAt: 3 };
  const pending = message({ seq: 3, createdAt: 1001 });
  const typed = { ...humanMessage('@白竜2 ' + SAMPLE_LABELS[0]), seq: 4, createdAt: 1002 };
  vi.spyOn(chatApi, 'choiceActivity').mockResolvedValue([answered, legacy, pending, typed]);
  await loadChoiceQueue();
  const state = useChoiceQueueStore.getState();
  expect(pickedAnswer(state, state.questions.get(answered.id)!)).toBe(0);
  expect(pickedAnswer(state, state.questions.get(pending.id)!)).toBeUndefined();
});

it('files legacy prose and choices sent before an author rename as answered without a label', async () => {
  const prose = message({ seq: 1 });
  const oldName = message({ seq: 3 });
  const proseReply = { ...humanMessage('来週の予定を見てからにします'), seq: 2, createdAt: 2 };
  const choiceReply = { ...humanMessage('@以前の名前 ' + SAMPLE_LABELS[0]), seq: 4, createdAt: 4 };
  vi.spyOn(chatApi, 'choiceActivity').mockResolvedValue([prose, proseReply, oldName, choiceReply]);

  await loadChoiceQueue();

  const state = useChoiceQueueStore.getState();
  expect(pickedAnswer(state, state.questions.get(prose.id)!)).toBeNull();
  expect(pickedAnswer(state, state.questions.get(oldName.id)!)).toBeNull();
});
