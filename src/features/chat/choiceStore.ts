// 選択肢ボタン（a2ui ブロック）を押したときの送信。チャンネルごとの送信中フラグで連打・A のあとの B・画面の切り替えを止める。
// 送るのは既存の send_message。失敗したら保存されていないので（再送トーストは付けず）フラグを下ろしてまた押せるようにする。
import { create } from 'zustand';
import { getAllAgents } from '@/features/agents';
import { useChannelsStore } from '@/features/channels';
import { errorMessage } from '@/shared/lib/errors';
import { notifyError } from '@/shared/ui';
import type { Agent, Message } from '@/shared/types/domain';
import { chatApi } from './api';
import { requestMention } from './composerRequests';
import { labelProblem } from './model/a2uiChoices';
import { findActiveProposal } from './model/choiceRead';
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

/** 押した時点の履歴・発言者・所属を確かめて、提案した AI の今の記録を返す。押せなければ理由 */
function choiceAuthor(target: ChoiceTarget): { agent: Agent } | { problem: string } {
  const messages: readonly Message[] = useChatStore.getState().logs[target.channelId]?.messages ?? [];
  if (findActiveProposal(messages) !== target.messageId) return { problem: t('choiceClosed') };
  const agent = getAllAgents().find((candidate) => candidate.id === target.authorId);
  if (!agent || agent.deletedAt !== null) return { problem: t('choiceDeleted') };
  const channel = useChannelsStore.getState().channels.find((candidate) => candidate.id === target.channelId);
  if (!channel?.memberIds.includes(target.authorId)) return { problem: t('choiceOutside') };
  return { agent };
}

/** 押した時点の状態で確かめて、送る文（@今の名前 ラベル）を作る。送れなければ理由 */
export function choiceContent(request: ChoiceRequest): { content: string } | { problem: string } {
  const checked = choiceAuthor(request);
  if ('problem' in checked) return checked;
  if (labelProblem(request.label, request.index) !== null) return { problem: t('choiceUnsupported') };
  return { content: `@${checked.agent.name} ${request.label}` };
}

/**
 * 「そのほか」: 送らずに、そのチャンネルの入力欄へ「@今の名前 」を用意する（アプリが付けるボタン。AI の出力からは作らない）。
 * 押せる条件は選択肢と同じ（送信中・押せない提案では何もしない）。用意できたら true
 */
export function startOtherReply(target: ChoiceTarget): boolean {
  if (useChoiceStore.getState().sending[target.channelId]) return false;
  const checked = choiceAuthor(target);
  if ('problem' in checked) {
    notifyError(checked.problem);
    return false;
  }
  const everyone = getAllAgents().filter((agent) => agent.deletedAt === null);
  return requestMention(target.channelId, { author: checked.agent, everyone });
}

/** 選択を人間の発言として送る。送れたら true（送信中・押せない状態なら送らずに false） */
export async function sendChoice(request: ChoiceRequest): Promise<boolean> {
  if (useChoiceStore.getState().sending[request.channelId]) return false;
  const checked = choiceContent(request);
  if ('problem' in checked) {
    notifyError(checked.problem);
    return false;
  }
  setSending(request.channelId, true);
  let message: Message;
  try {
    message = await chatApi.send(request.channelId, checked.content, []);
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
