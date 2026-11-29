import { expect, it } from 'vitest';
import { draftWithMention } from './mentionDraft';

const haru = { id: 'haru', name: 'ハル' };
const haru2 = { id: 'haru2', name: 'ハル2' };
const muse = { id: 'muse', name: 'Muse' };
const everyone = [haru, haru2, muse];

it.each([
  ['an empty draft', '', '@ハル '],
  ['a blank draft', '  \n ', '@ハル '],
  ['other text', '相談です', '@ハル 相談です'],
  ['a mention of someone else', '@Muse 見て', '@ハル @Muse 見て'],
  // 全員を候補にして照合するので、「@ハル2」を「@ハル」と取り違えない（作者だけで見ると取り違える）
  ['a longer name that starts with the name', '@ハル2 相談', '@ハル @ハル2 相談'],
  ['the name only inside a code block', '```\n@ハル\n```', '@ハル ```\n@ハル\n```'],
])('adds "@name " for %s', (_name, current, expected) => {
  expect(draftWithMention(current, haru, everyone)).toBe(expected);
});

it.each([
  ['the same mention', '@ハル 相談'],
  ['a full-width mark', '＠ハル 相談'],
  ['a mention in the middle', 'さっきの件 @ハル よろしく'],
])('leaves the draft as is when it already has %s', (_name, current) => {
  expect(draftWithMention(current, haru, everyone)).toBeNull();
});

it('ignores case for Latin names', () => {
  expect(draftWithMention('@muse ok', muse, everyone)).toBeNull();
  expect(draftWithMention('@ハル ok', haru2, everyone)).toBe('@ハル2 @ハル ok');
});
