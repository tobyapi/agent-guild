// ブラウザ用のモックが返す選択肢（「N択」の返事）は、画面の読み取りで A.〜の N 個のボタンになる。
import { describe, expect, it } from 'vitest';
import { choiceLabels, choiceReply } from '@/shared/api/mock/conversation/choiceReplies';
import type { Message } from '@/shared/types/domain';
import { readChoiceView } from './choiceRead';

const agentMessage = (content: string): Message =>
  ({
    id: 'm',
    channelId: 'c',
    authorId: 'agent',
    content,
    kind: 'chat',
    mentions: [],
    delegationId: null,
  }) as unknown as Message;

describe('モックの選択肢の返事', () => {
  it.each([2, 3, 4, 5])('%i択の返事は %i 個のボタンになり、本文からブロックが消える', (n) => {
    const view = readChoiceView(agentMessage(choiceReply(n, '勉強会')));
    expect(view.read).toEqual({ kind: 'buttons', labels: choiceLabels(n) });
    expect(view.content).not.toContain('```');
  });
});
