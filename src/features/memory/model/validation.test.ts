import { beforeEach, expect, it } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import { card } from '../memory.test-support';
import { BODY_MAX } from './limits';
import { bodyProblem, draftOf, emptyDraft, singleLine, topicMatches, topicProblem } from './validation';

beforeEach(() => applyLanguage('ja'));

it('accepts a single line of 1 to 300 characters after trimming', () => {
  expect(bodyProblem('  数値には出典を添える  ')).toBeNull();
  expect(bodyProblem('あ'.repeat(BODY_MAX))).toBeNull();
  expect(bodyProblem('')).toBe('内容を入力してください');
  expect(bodyProblem('   ')).toBe('内容を入力してください');
  expect(bodyProblem('あ'.repeat(BODY_MAX + 1))).toBe('内容は 300 文字以内にしてください');
});

it('counts code points like Rust, so emoji are one character each', () => {
  expect(bodyProblem('😀'.repeat(BODY_MAX))).toBeNull();
  expect(bodyProblem('😀'.repeat(BODY_MAX + 1))).not.toBeNull();
});

it('rejects line breaks, tabs and other control characters inside the body', () => {
  expect(bodyProblem('一行目\n二行目')).toBe('改行やタブは使えません。1 行で入力してください');
  expect(bodyProblem('列\t列')).not.toBeNull();
  expect(bodyProblem('段落\u2029段落')).not.toBeNull();
  expect(bodyProblem('末尾の改行は削る\n')).toBeNull();
});

it('turns pasted line breaks and tabs into single spaces', () => {
  expect(singleLine('一行目\r\n二行目\t\t三')).toBe('一行目 二行目 三');
  expect(singleLine('そのまま')).toBe('そのまま');
});

it('needs a topic of at least 2 characters after trimming', () => {
  expect(topicProblem(' 金 ')).toBe('話題は 2 文字以上で入力してください');
  expect(topicProblem('金曜')).toBeNull();
});

it('previews the memories a topic would forget: contains the word, ASCII case-insensitive, never the board', () => {
  const cards = [
    card({ id: 1, body: 'Rust の版を上げた' }),
    card({ id: 2, body: 'rustfmt の幅は 120', kind: 'core' }),
    card({ id: 3, body: 'RUST の話', archivedAt: 1 }),
    card({ id: 4, body: 'Rust の黒板', kind: 'board', agentId: null, channelId: 'lobby' }),
    card({ id: 5, body: 'TypeScript の話' }),
  ];
  expect(topicMatches(cards, ' rust ').map((item) => item.id)).toEqual([1, 2, 3]);
  expect(topicMatches(cards, 'r')).toEqual([]);
});

it('builds drafts for adding and for editing', () => {
  expect(emptyDraft()).toEqual({ body: '', class: 'note', importance: 3, kind: 'episode', channelId: null });
  const pinned = card({ id: 1, kind: 'core', class: 'lesson', importance: 5, channelId: 'lobby', body: '結論から' });
  expect(draftOf(pinned)).toEqual({
    body: '結論から',
    class: 'lesson',
    importance: 5,
    kind: 'core',
    channelId: 'lobby',
  });
  expect(draftOf(card({ id: 2, kind: 'board' })).kind).toBe('episode');
});
