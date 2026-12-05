import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import { indexChoiceMessage, useChoiceQueueStore } from './choiceQueueStore';
import { startOtherReply } from './choiceStore';
import { onMentionRequest } from './composerRequests';
import { message, proposal, sampleSurface } from './model/choiceFixtures.test-support';

vi.mock('@/features/agents', () => ({
  getAllAgents: () => [{ id: 'agent-a', name: '白竜2', deletedAt: null }],
}));
vi.mock('@/features/channels', () => ({
  useChannelsStore: { getState: () => ({ channels: [{ id: 'c', memberIds: ['agent-a'] }] }) },
}));
vi.mock('@/shared/ui', () => ({ notifyError: vi.fn() }));

const target = { channelId: 'c', messageId: 'p', authorId: 'agent-a' };

function readDraftQuote() {
  const received: string[] = [];
  onTestFinished(onMentionRequest(target.channelId, ({ quote }) => received.push(quote ?? '')));
  expect(startOtherReply(target, true)).toBe(true);
  expect(received).toHaveLength(1);
  return received[0];
}

afterEach(() => {
  applyLanguage('ja');
  useChoiceQueueStore.setState({ questions: new Map() });
});

it.each([
  ['ja', '（選択肢: {labels}）'],
  ['en', '(Choices: {labels})'],
  ['zh-Hans', '（选项：{labels}）'],
  ['zh-Hant', '（選項：{labels}）'],
  ['ko', '(선택지: {labels})'],
] as const)('quotes all the original choice labels in %s', (language, suffix) => {
  applyLanguage(language);
  const labels = ['A', 'B', 'C', 'D', 'E'].map((letter) => `${letter}. ${'📋'.repeat(57)}`);
  const surface = sampleSurface();
  surface.createSurface.dataModel.o = labels.map((t) => ({ t }));
  indexChoiceMessage(message({ id: target.messageId, content: proposal(JSON.stringify(surface)) }));

  expect(readDraftQuote()?.endsWith(suffix.replace('{labels}', labels.join(' / ')))).toBe(true);
});

it('neutralizes mentions in both the question and choice labels and bounds the quoted label length', () => {
  applyLanguage('ja');
  indexChoiceMessage(message({ id: target.messageId }));
  const { questions } = useChoiceQueueStore.getState();
  // A2UI のパーサーを通らないラベルがキューに入ったときも、引用でメンションにしない。
  useChoiceQueueStore.setState({
    questions: new Map(questions).set(target.messageId, {
      ...questions.get(target.messageId)!,
      summary: '@別名 に聞く？',
      labels: ['A. @Claude と＠ハルと﹫白竜2', 'B. ' + '📋'.repeat(58)],
    }),
  });

  const quote = readDraftQuote();
  expect(quote).toContain('「@ 別名 に聞く？」');
  expect(quote).toContain(`（選択肢: A. @ Claude と＠ ハルと﹫ 白竜2 / B. ${'📋'.repeat(56)}…）`);
});
