// モックの選択肢つきの返答: 「N択」（2〜5）だけに反応する（ボタンになるかは features/chat/model/choiceRead.mock.test.ts）。
import { describe, expect, it } from 'vitest';
import { HUMAN_ID } from '@/shared/types/domain';
import type { Message } from '@/shared/types/domain';
import { choiceCountOf, choiceLabels } from './choiceReplies';

const message = (content: string, authorId: string = HUMAN_ID): Message =>
  ({
    id: 'm',
    channelId: 'c',
    authorId,
    content,
    kind: 'chat',
    mentions: [],
    delegationId: null,
    replyToId: null,
  }) as unknown as Message;

describe('choiceCountOf', () => {
  it('人間の発言の「N択」（2〜5、全角も）だけを数える', () => {
    expect(choiceCountOf(message('@ハル 案を2択で'))).toBe(2);
    expect(choiceCountOf(message('５択でお願い'))).toBe(5);
    expect(choiceCountOf(message('1択'))).toBeNull();
    expect(choiceCountOf(message('6択'))).toBeNull();
    expect(choiceCountOf(message('3つ調べて'))).toBeNull();
    expect(choiceCountOf(message('@ハル\n\n> 「次回を3択で」への返事:\n\n参加人数を見て決めます'))).toBeNull();
    expect(choiceCountOf(message('3択', 'agent'))).toBeNull();
    expect(choiceCountOf(undefined)).toBeNull();
  });

  it('選択肢での回答の中に「N択」があっても新しい質問を出さない', () => {
    expect(choiceCountOf({ ...message('@ハル A. 3択で続ける'), replyToId: 'q' })).toBeNull();
  });
});

describe('choiceLabels', () => {
  it('A.〜の n 個', () => {
    expect(choiceLabels(2)).toEqual(['A. 案その1', 'B. 案その2']);
    expect(choiceLabels(5).at(-1)).toBe('E. 案その5');
  });
});
