// A2UI の選択肢を、質問に紐づく人間の発言として送る。
import { create } from 'zustand';
import { getAllAgents } from '@/features/agents';
import { useChannelsStore } from '@/features/channels';
import { errorMessage } from '@/shared/lib/errors';
import { formatDateTime } from '@/shared/lib/time';
import { notifyError } from '@/shared/ui';
import type { Agent, Message } from '@/shared/types/domain';
import { chatApi } from './api';
import { requestMention } from './composerRequests';
import { CHOICE_LABEL_MAX, labelProblem } from './model/a2uiChoices';
import { choiceSource, findActiveProposal, readChoiceView } from './model/choiceRead';
import { useChoiceQueueStore } from './choiceQueueStore';
import { receiveMessage, useChatStore } from './store';
import { t } from './i18n';

interface ChoiceStoreState {
  /** 送信中のチャンネル */
  sending: Record<string, true>;
}

export const useChoiceStore = create<ChoiceStoreState>()(() => ({ sending: {} }));

export function useChoiceSending(channelId: string): boolean {
  return useChoiceStore((state) => state.sending[channelId] === true);
}

function setSending(channelId: string, on: boolean): void {
  useChoiceStore.setState((state) => {
    const sending = { ...state.sending };
    if (on) sending[channelId] = true;
    else delete sending[channelId];
    return { sending };
  });
}

export interface ChoiceRequest {
  channelId: string;
  /** 提案の発言 */
  messageId: string;
  /** 提案した AI */
  authorId: string;
  label: string;
  /** 何番目の選択肢か（0 から） */
  index: number;
}

/** どの提案か（「そのほか」はラベルを持たない） */
export type ChoiceTarget = Pick<ChoiceRequest, 'channelId' | 'messageId' | 'authorId'>;

function targetQuestion(target: ChoiceTarget, fromQueue: boolean) {
  if (fromQueue) return useChoiceQueueStore.getState().questions.get(target.messageId);
  const messages = useChatStore.getState().logs[target.channelId]?.messages ?? [];
  if (findActiveProposal(messages) !== target.messageId) return;
  const message = messages.find((candidate) => candidate.id === target.messageId);
  if (!message) return;
  const read = readChoiceView(message, choiceSource(message)).read;
  if (read?.kind === 'buttons') return { ...message, labels: read.labels };
}

function checkedChoice(
  target: ChoiceTarget,
  fromQueue: boolean,
): { agent: Agent; labels: string[] } | { problem: string } {
  const queue = useChoiceQueueStore.getState();
  const question = targetQuestion(target, fromQueue);
  if (!question || question.authorId !== target.authorId || question.channelId !== target.channelId) {
    return { problem: t('choiceClosed') };
  }
  if (queue.closed.has(target.messageId)) return { problem: t('choiceDismissed') };
  if (queue.replies.has(target.messageId) || queue.legacyAnswers.has(target.messageId)) {
    return { problem: t('choiceAnswered') };
  }
  const agent = getAllAgents().find((candidate) => candidate.id === target.authorId && candidate.deletedAt === null);
  if (!agent) return { problem: t('choiceDeleted') };
  const channel = useChannelsStore.getState().channels.find((candidate) => candidate.id === target.channelId);
  if (!channel?.memberIds.includes(target.authorId)) return { problem: t('choiceOutside') };
  if (question.seq <= (channel.historyAfterSeq ?? 0)) return { problem: t('choiceArchived') };
  return { agent, labels: question.labels };
}

// 引用した質問や選択肢から、別のエージェントを呼ばない。
function neutralizeMentions(text: string): string {
  return text.replace(/[@＠﹫]/gu, '$& ');
}

function quoteChoiceLabel(label: string): string {
  const characters = Array.from(neutralizeMentions(label));
  if (characters.length <= CHOICE_LABEL_MAX) return characters.join('');
  return `${characters.slice(0, CHOICE_LABEL_MAX - 1).join('')}…`;
}

/**
 * 「そのほか」: 送らずに、そのチャンネルの入力欄へ「@今の名前 」を用意する（アプリが付けるボタン。AI の出力からは作らない）。
 * 押せる条件は選択肢と同じ（送信中・押せない提案では何もしない）。用意できたら true
 */
export function startOtherReply(target: ChoiceTarget, fromQueue = false): boolean {
  if (useChoiceStore.getState().sending[target.channelId]) return false;
  const checked = checkedChoice(target, fromQueue);
  if ('problem' in checked) {
    notifyError(checked.problem);
    return false;
  }
  const everyone = getAllAgents().filter((agent) => agent.deletedAt === null);
  const question = fromQueue ? useChoiceQueueStore.getState().questions.get(target.messageId) : undefined;
  const quote = question
    ? `> ${t('queueOtherQuote', {
        time: formatDateTime(question.createdAt),
        summary: neutralizeMentions(question.summary) || t('queueQuestion'),
        choices: checked.labels.map(quoteChoiceLabel).join(' / '),
      })}`
    : undefined;
  return requestMention(target.channelId, { author: checked.agent, everyone, quote });
}

/** 選択を人間の発言として送る。送れたら true（送信中・押せない状態なら送らずに false） */
export async function sendChoice(request: ChoiceRequest, fromQueue = false): Promise<boolean> {
  if (useChoiceStore.getState().sending[request.channelId]) return false;
  const checked = checkedChoice(request, fromQueue);
  if ('problem' in checked) {
    notifyError(checked.problem);
    return false;
  }
  if (labelProblem(request.label, request.index) !== null || checked.labels[request.index] !== request.label) {
    notifyError(t('choiceUnsupported'));
    return false;
  }
  setSending(request.channelId, true);
  let message: Message;
  try {
    message = await chatApi.sendChoice(request.channelId, request.messageId, request.label);
  } catch (error) {
    setSending(request.channelId, false);
    notifyError(t('choiceSendFailed', { reason: errorMessage(error) }));
    return false;
  }
  try {
    receiveMessage(message);
  } catch (error) {
    // 送信は済んでいる（保存済み）ので再送はしない。取り込みの失敗は記録だけ残す
    console.warn('The sent choice could not be added to the log', error);
  } finally {
    setSending(request.channelId, false);
  }
  return true;
}
