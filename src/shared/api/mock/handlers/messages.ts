// 発言の一覧（seq のカーソルでページング）・送信・停止と、割り振りの一覧。
import { DELEGATION_LIST_MAX, MESSAGE_PAGE_MAX, MESSAGE_PAGE_SIZE } from '@/shared/lib/limits';
import { HUMAN_ID, SYSTEM_ID } from '@/shared/types/domain';
import { attachmentData, storeAttachments } from '../attachments';
import { fail, postMessage, requireChannel } from '../runtime';
import type { HandlerGroup } from './types';

type MessageCommands =
  | 'get_skill_record_truncated'
  | 'list_messages'
  | 'send_message'
  | 'list_choice_activity'
  | 'send_choice_answer'
  | 'get_attachment'
  | 'reveal_attachment'
  | 'reveal_local_file'
  | 'read_local_image'
  | 'stop_channel'
  | 'list_operation_approvals'
  | 'respond_to_operation_approval'
  | 'list_delegations';

export const messageHandlers: HandlerGroup<MessageCommands> = {
  list_operation_approvals: () => [],
  respond_to_operation_approval: () => false,
  get_skill_record_truncated: () => false,
  /** beforeSeq より前の発言を新しいほうから limit 件、seq の昇順で返す */
  list_messages({ channelId, beforeSeq, limit }, runtime) {
    requireChannel(runtime, channelId);
    const size = Math.min(Math.max(limit ?? MESSAGE_PAGE_SIZE, 1), MESSAGE_PAGE_MAX);
    const older = runtime.state.messages.filter(
      (message) => message.channelId === channelId && (beforeSeq === null || message.seq < beforeSeq),
    );
    return older.slice(-size);
  },

  list_choice_activity({ beforeSeq, legacyBeforeMs, limit }, runtime) {
    const size = Math.min(Math.max(limit, 1), MESSAGE_PAGE_MAX);
    return runtime.state.messages
      .filter((message) => beforeSeq === null || message.seq < beforeSeq)
      .filter((message) =>
        message.authorId === HUMAN_ID
          ? message.replyToId !== null || message.createdAt < legacyBeforeMs
          : message.authorId !== SYSTEM_ID && message.kind === 'chat' && message.content.toLowerCase().includes('a2ui'),
      )
      .slice(-size);
  },

  send_choice_answer({ channelId, questionId, label }, runtime) {
    const channel = requireChannel(runtime, channelId);
    const question = runtime.state.messages.find(
      (message) =>
        message.id === questionId &&
        message.channelId === channelId &&
        message.kind === 'chat' &&
        message.seq > (channel.historyAfterSeq ?? 0) &&
        message.content.toLowerCase().includes('a2ui'),
    );
    const author = runtime.state.agents.find(
      (agent) => agent.id === question?.authorId && agent.deletedAt === null && channel.memberIds.includes(agent.id),
    );
    if (!author) return fail('validation', 'この質問には回答できません');
    const existing = runtime.state.messages.find(
      (message) => message.channelId === channelId && message.authorId === HUMAN_ID && message.replyToId === questionId,
    );
    if (existing) return existing;
    const message = postMessage(runtime, {
      channelId,
      authorId: HUMAN_ID,
      content: '@' + author.name + ' ' + label,
      kind: 'chat',
      replyToId: questionId,
    });
    runtime.conversation.onHumanMessage(message, channel);
    return message;
  },

  /** 画像・ファイルだけの発言は本文が空でよい */
  send_message({ channelId, content, attachments }, runtime) {
    const channel = requireChannel(runtime, channelId);
    const text = content.trim();
    if (text === '' && attachments.length === 0) fail('validation', 'メッセージを入力してください', 'content');
    const stored = storeAttachments(runtime, attachments);
    const draft = { channelId, authorId: HUMAN_ID, content: text, attachments: stored, kind: 'chat' as const };
    const message = postMessage(runtime, draft);
    runtime.conversation.onHumanMessage(message, channel);
    return message;
  },

  get_attachment: ({ messageId, attachmentId }, runtime) => attachmentData(runtime, messageId, attachmentId),

  /** ブラウザにはファイラがないので、添付があるかを確かめるだけ */
  reveal_attachment({ messageId, attachmentId }, runtime) {
    attachmentData(runtime, messageId, attachmentId);
    return null;
  },

  /** ブラウザのモックにはローカルファイルへのアクセスがない */
  reveal_local_file: () => null,
  read_local_image: () => ({ status: 'unsupported' }),

  stop_channel({ channelId }, runtime) {
    requireChannel(runtime, channelId);
    runtime.conversation.stop(channelId);
    return null;
  },

  /** createdAt の昇順、新しい方から DELEGATION_LIST_MAX 件 */
  list_delegations({ channelId }, runtime) {
    requireChannel(runtime, channelId);
    return runtime.state.delegations
      .filter((delegation) => delegation.channelId === channelId)
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(-DELEGATION_LIST_MAX);
  },
};
