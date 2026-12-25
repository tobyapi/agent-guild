// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { applyChannelsSnapshot, selectChannel } from '@/features/channels';
import type { Channel, Message } from '@/shared/types/domain';
import { chatApi } from '../api';
import { ChoiceBlock } from '../components/ChoiceBlock';
import { message, proposal } from '../model/choiceFixtures.test-support';
import { readChoiceView } from '../model/choiceRead';
import { receiveMessage, useChatStore } from '../store';
import { useChannelLog } from './useChannelLog';
import { useChoiceViews } from './useChoiceViews';

const channel: Channel = {
  id: 'c',
  name: 'c',
  topic: '',
  icon: '',
  isLobby: false,
  memberIds: ['me', 'agent-a'],
  createdAt: 0,
  roles: [],
};
const author = {
  name: 'ハル',
  avatar: '',
  color: '',
  frame: '',
  human: false,
  deleted: false,
  tag: null,
  backend: null,
};
const resolve = () => author;

function Questions() {
  const { messages } = useChannelLog(channel.id);
  const view = useChoiceViews(messages, resolve, channel);
  return messages.map((msg) => {
    const { read } = readChoiceView(msg);
    if (read?.kind !== 'buttons') return null;
    const { choiceGate, choiceAnswer } = view(msg, author);
    return (
      <ChoiceBlock
        key={msg.id}
        messageId={msg.id}
        channelId={channel.id}
        authorId={msg.authorId}
        gate={choiceGate}
        answer={choiceAnswer}
        read={read}
      />
    );
  });
}

afterEach(() => {
  cleanup();
  applyChannelsSnapshot([]);
  vi.restoreAllMocks();
});

it.each(['未回答', '人間が回答', '壊れた提案'])('最後の150件にある質問のボタンは全履歴と同じになる（%s）', (kind) => {
  applyChannelsSnapshot([channel, { ...channel, id: 'b' }]);
  const list = vi.spyOn(chatApi, 'list');
  const items: Message[] = Array.from({ length: 200 }, (_, i) => message({ seq: i + 1, content: '会話' }));
  items[50]!.content = proposal();
  items[51]!.authorId = 'me';
  items[180]!.content = proposal();
  if (kind === '人間が回答') items[190]!.authorId = 'me';
  if (kind === '壊れた提案') items[190]!.content = proposal('{');
  useChatStore.setState({
    logs: { c: { messages: items, status: 'ready', hasMore: false, loadingOlder: false, liveAfterSeq: 200 } },
  });
  const buttons = () => {
    const ui = render(<Questions />);
    const result = Array.from(ui.container.querySelectorAll('button'), (b) => b.disabled);
    ui.unmount();
    return result;
  };
  const before = buttons();
  expect(before).toEqual([...Array<boolean>(4).fill(true), ...Array<boolean>(4).fill(kind !== '未回答')]);
  selectChannel('b');
  expect(useChatStore.getState().logs.c?.messages[0]).toBe(items[50]);
  selectChannel('c');
  expect(buttons()).toEqual(before);
  expect(list).not.toHaveBeenCalled();
  selectChannel('b');
  act(() => receiveMessage(message({ seq: 201, content: '返信', authorId: 'me' })));
  selectChannel('c');
  expect(buttons()).toEqual([true, true, true, true]);
});
