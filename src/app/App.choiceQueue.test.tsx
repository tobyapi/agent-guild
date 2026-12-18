// @vitest-environment jsdom
import { fireEvent, screen, within } from '@testing-library/react';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { invoke } from '@/shared/api';
import { advance, bootApp, closeApp, openDialog } from './appFlow.test-support';

const scroll = vi.fn();
beforeAll(async () => {
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: scroll, configurable: true });
  await bootApp();
}, 30_000);
afterAll(() => {
  closeApp();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

async function finish<T>(pending: Promise<T>) {
  await advance(400);
  return pending;
}

const queueButton = () => screen.getByRole('button', { name: /^あとで答える/ });
const queue = () => within(openDialog());
const card = (text: string) => {
  const match = queue()
    .getByRole('heading', { name: new RegExp(text) })
    .closest('article');
  if (!match) throw new Error('質問カードがありません');
  return within(match);
};
const click = (target: HTMLElement) => fireEvent.click(target);

// The first flow renders both channels from scratch; allow for slow runners like the other app flows
it(
  'keeps two channels’ questions after intervening text and records each button answer against the right question',
  { timeout: 30_000 },
  async () => {
    const channel = await finish(
      invoke('create_channel', {
        name: '設計',
        topic: '',
        icon: '',
        memberIds: ['agent-hal'],
      }),
    );
    const sendLobby = (content: string) =>
      finish(invoke('send_message', { channelId: 'channel-lobby', content, attachments: [] }));
    await sendLobby('@ハル 次の勉強会を3択で');
    await advance(15_000);
    await sendLobby('@ハル 自由文で相談しました');
    await finish(invoke('send_message', { channelId: channel.id, content: '@ハル 配布方法を2択で', attachments: [] }));
    await advance(15_000);
    await finish(
      invoke('send_message', { channelId: channel.id, content: '@ハル 自由文で返信しました', attachments: [] }),
    );
    await advance(15_000);
    expect(queueButton().getAttribute('aria-label')).toBe('あとで答える（未回答 2 件）');
    click(queueButton());
    expect(card('配布方法').getByText(/設計/)).toBeTruthy();
    expect(card('次の勉強会').getByText(/ロビー/)).toBeTruthy();

    click(card('配布方法').getByRole('button', { name: 'B. 案その2' }));
    await advance(15_000);
    expect(queue().queryByRole('heading', { name: /配布方法/ })).toBeNull();
    expect(queueButton().getAttribute('aria-label')).toBe('あとで答える（未回答 1 件）');
    click(queue().getByRole('button', { name: '回答済み' }));
    expect(card('配布方法').getByText('B. 案その2')).toBeTruthy();
    const log = await finish(invoke('list_messages', { channelId: channel.id, beforeSeq: null, limit: 20 }));
    const question = log.find((message) => message.content.includes('について、2つの案から'));
    const answer = log.find((message) => message.content === '@ハル B. 案その2');
    expect(answer?.replyToId).toBe(question?.id);
    expect(answer?.replyToId).toBeTruthy();

    click(card('配布方法').getByRole('button', { name: 'チャンネルで見る' }));
    await advance(500);
    expect(screen.getByRole('heading', { name: '設計' })).toBeTruthy();
    expect(document.getElementById('message-' + question?.id)?.dataset.highlight).toBe('on');
    expect(scroll).toHaveBeenCalled();
    click(queueButton());
    click(card('次の勉強会').getByRole('button', { name: 'チャンネルで見る' }));
    await advance(500);
    expect(screen.getByRole('heading', { name: 'ロビー' })).toBeTruthy();
    expect(queueButton().getAttribute('aria-label')).toBe('あとで答える（未回答 1 件）');

    click(queueButton());
    click(card('次の勉強会').getByRole('button', { name: /^閉じる$/ }));
    expect(queue().getByText('未回答の質問はありません')).toBeTruthy();
    expect(queueButton().getAttribute('aria-label')).toBe('あとで答える');
  },
);

it('also files a choice sent from the channel under Answered', async () => {
  click(queue().getByRole('button', { name: '閉じる' }));
  await finish(
    invoke('send_message', { channelId: 'channel-lobby', content: '@ハル 会場候補を4択で', attachments: [] }),
  );
  await advance(15_000);
  const articles = within(screen.getByRole('log')).getAllByRole('article');
  const latest = articles.at(-1)!;
  click(within(latest).getByRole('button', { name: 'C. 案その3' }));
  await advance(15_000);
  expect(queueButton().getAttribute('aria-label')).toBe('あとで答える');
  click(queueButton());
  click(queue().getByRole('button', { name: '回答済み' }));
  expect(card('会場候補').getByText('C. 案その3')).toBeTruthy();
});

it('shows the question and adjacent context from a long Markdown post in the queue', async () => {
  click(queue().getByRole('button', { name: '閉じる' }));
  await finish(
    invoke('send_message', { channelId: 'channel-lobby', content: '@ハル 詳細な比較を2択で', attachments: [] }),
  );
  await advance(15_000);
  click(queueButton());

  const summary = card('詳細な比較').getByRole('heading').textContent;
  expect(summary).toContain('2つの案から選んでください。');
  expect(summary).toContain('当日の問い合わせを確認する担当を決めます。');
  expect(summary).not.toMatch(/次回の配布方法を|##|\*\*/u);
  expect(Array.from(summary).length).toBeLessThanOrEqual(220);
});

it('prefills and sends the question quote from Other while retaining the draft and the pending question', async () => {
  click(openDialog().querySelector<HTMLButtonElement>('button[aria-label="閉じる"]')!);
  const composer = screen.getByRole<HTMLTextAreaElement>('textbox', { name: '#ロビー へのメッセージ' });
  fireEvent.change(composer, { target: { value: '前に書いた返事です' } });
  click(queueButton());
  click(card('詳細な比較').getByRole('button', { name: /そのほか/ }));
  await advance(500);

  expect(composer.value).toMatch(
    /^@ハル\n\n> .* の質問「.*詳細な比較.*」への返事: （選択肢: A\. 案その1 \/ B\. 案その2）\n\n前に書いた返事です$/u,
  );
  expect(document.activeElement).toBe(composer);
  fireEvent.keyDown(composer, { key: 'Enter' });
  await advance(15_000);

  const log = await finish(invoke('list_messages', { channelId: 'channel-lobby', beforeSeq: null, limit: 20 }));
  const reply = log.find((message) => message.authorId === 'me' && message.content.endsWith('前に書いた返事です'));
  expect(reply?.content).toContain('」への返事: （選択肢: A. 案その1 / B. 案その2）');
  expect(reply?.replyToId).toBeNull();
  expect(queueButton().getAttribute('aria-label')).toBe('あとで答える（未回答 1 件）');
});

it('removes a deleted author’s pending question from the queue and its badge', async () => {
  click(queueButton());
  expect(card('詳細な比較').getByRole('button', { name: 'A. 案その1' })).toBeTruthy();
  await finish(invoke('delete_agent', { id: 'agent-hal' }));
  await advance(500);

  expect(queue().getByText('未回答の質問はありません')).toBeTruthy();
  expect(queueButton().getAttribute('aria-label')).toBe('あとで答える');
});
