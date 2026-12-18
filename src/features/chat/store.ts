// チャンネルごとの発言（開いたチャンネルの分だけ取得し、message-created を id で冪等に足す）。
import { create } from 'zustand';
import { useChannelsStore } from '@/features/channels';
import { errorCode, errorMessage } from '@/shared/lib/errors';
import { MESSAGE_PAGE_SIZE } from '@/shared/lib/limits';
import { notifyError, reportError } from '@/shared/ui';
import type { Channel, Message } from '@/shared/types/domain';
import { chatApi } from './api';
import { indexChoiceMessage } from './choiceQueueStore';
import { primeAttachment } from './attachmentStore';
import { toAttachmentInput, type PendingAttachment } from './model/pendingAttachments';
import { mergeMessages } from './model/messages';
import { tComposer } from './i18n/composer';

export interface ChannelLog {
  /** seq の昇順 */
  messages: Message[];
  /** さらに古い発言があるか */
  hasMore: boolean;
  /** 離脱時に古い側を外した。外した範囲は再配送でなく beforeSeq で連続して戻す。 */
  trimmed?: boolean;
  status: 'loading' | 'ready' | 'error';
  loadingOlder: boolean;
  /** 最初の読み込みで届いた最後の seq。これより新しい発言はライブで届いたもの（登場の動きをつける） */
  liveAfterSeq: number;
}

interface ChatStoreState {
  logs: Record<string, ChannelLog>;
}

const EMPTY_LOG: ChannelLog = { messages: [], hasMore: false, status: 'loading', loadingOlder: false, liveAfterSeq: 0 };

export const useChatStore = create<ChatStoreState>()(() => ({ logs: {} }));

const INACTIVE_LIMIT = 150;
const pending = new Map<string, AbortController>();

function retainLatest(log: ChannelLog): ChannelLog {
  if (log.messages.length <= INACTIVE_LIMIT) return log;
  return { ...log, messages: log.messages.slice(-INACTIVE_LIMIT), hasMore: true, trimmed: true };
}

function cancelRead(id: string): void {
  pending.get(id)?.abort();
  pending.delete(id);
}

function removeMissingLogs(channels: readonly Channel[]): void {
  const { logs } = useChatStore.getState();
  const keep = new Set(channels.map((channel) => channel.id));
  const removed = Object.keys(logs).filter((id) => !keep.has(id));
  if (!removed.length) return;
  const next = { ...logs };
  for (const id of removed) {
    cancelRead(id);
    delete next[id];
  }
  useChatStore.setState({ logs: next });
}

useChannelsStore.subscribe?.(({ channels, activeId }, previous) => {
  if (channels !== previous.channels) removeMissingLogs(channels);
  const id = previous.activeId;
  if (id === null || id === activeId) return;
  const log = useChatStore.getState().logs[id];
  if (!log || (!log.loadingOlder && log.messages.length <= INACTIVE_LIMIT)) return;
  // 離脱前の beforeSeq で取ったページは、切り詰めた履歴とつながらないことがある。
  if (log.loadingOlder) cancelRead(id);
  patch(id, () => ({ loadingOlder: false }));
});

function inactive(id: string): boolean {
  const { activeId } = useChannelsStore.getState();
  return activeId !== null && id !== activeId;
}

function patch(channelId: string, update: (log: ChannelLog) => Partial<ChannelLog>): void {
  useChatStore.setState((state) => {
    const log = state.logs[channelId] ?? EMPTY_LOG;
    const next = { ...log, ...update(log) };
    return { logs: { ...state.logs, [channelId]: inactive(channelId) ? retainLatest(next) : next } };
  });
}

function retainedStart(log: ChannelLog): number {
  return log.trimmed && log.hasMore ? (log.messages[0]?.seq ?? 0) : 0;
}

// 初回取得中に離脱して新着だけで上限を超えた場合、古い応答で遡りの起点を飛び越さない。
function mergePage(log: ChannelLog, page: Message[], initial: boolean): Message[] {
  const start = initial ? retainedStart(log) : 0;
  const incoming = start ? page.filter((message) => message.seq >= start) : page;
  return mergeMessages(log.messages, incoming);
}

// IPC 自体は止められない。削除時に待機を解き、同じ ID で開き直しても前の応答は使わない。
async function readPage(channelId: string, beforeSeq: number | null): Promise<void> {
  const initial = beforeSeq === null;
  const request = new AbortController();
  pending.set(channelId, request);
  const cancelled = new Promise<null>((resolve) => {
    request.signal.onabort = () => resolve(null);
  });
  patch(channelId, () => (initial ? { status: 'loading' } : { loadingOlder: true }));
  try {
    const page = await Promise.race([chatApi.list(channelId, beforeSeq, MESSAGE_PAGE_SIZE), cancelled]);
    if (!page || request.signal.aborted) return;
    patch(channelId, (log) => ({
      messages: mergePage(log, page, initial),
      hasMore: (initial && log.hasMore) || page.length === MESSAGE_PAGE_SIZE,
      status: 'ready',
      loadingOlder: false,
      liveAfterSeq: initial ? (page.at(-1)?.seq ?? 0) : log.liveAfterSeq,
    }));
  } catch (error) {
    if (request.signal.aborted) return;
    patch(channelId, () => (initial ? { status: 'error' } : { loadingOlder: false }));
    reportError(error);
  } finally {
    if (pending.get(channelId) === request) pending.delete(channelId);
  }
}

/** 最新のページを読む（読み込み済みなら何もしない。届いたイベントで最新に保たれている） */
export async function loadLatest(channelId: string): Promise<void> {
  const current = useChatStore.getState().logs[channelId];
  if (current && current.status !== 'error') return;
  if (!useChannelsStore.getState().channels.some((channel) => channel.id === channelId)) return;
  return readPage(channelId, null);
}

/** 過去のページを読む（beforeSeq = いま持っているいちばん古い発言） */
export async function loadOlder(channelId: string): Promise<void> {
  const log = useChatStore.getState().logs[channelId];
  const oldest = log?.messages[0];
  if (!oldest || log?.status !== 'ready' || log.loadingOlder || !log.hasMore || inactive(channelId)) return;
  return readPage(channelId, oldest.seq);
}

function waitForLogLoad(channelId: string): Promise<void> {
  return new Promise((resolve) => {
    const unsubscribe = useChatStore.subscribe((state) => {
      const current = state.logs[channelId];
      if (current?.status === 'loading' || current?.loadingOlder) return;
      unsubscribe();
      resolve();
    });
  });
}

/** 一覧から開いた質問まで、チャンネルの履歴を通常のページングでつなぐ。 */
export async function loadThroughMessage(
  channelId: string,
  messageId: string,
  stillActive: () => boolean,
): Promise<boolean> {
  await loadLatest(channelId);
  while (stillActive()) {
    const log = useChatStore.getState().logs[channelId];
    if (!log || log.status === 'error') return false;
    if (log.messages.some((message) => message.id === messageId)) return true;
    if (log.status === 'loading' || log.loadingOlder) {
      await waitForLogLoad(channelId);
      continue;
    }
    if (!log.hasMore) return false;
    await loadOlder(channelId);
    const after = useChatStore.getState().logs[channelId];
    if (!after || after.messages[0]?.seq === log.messages[0]?.seq) return false;
  }
  return false;
}

/** message-created: 読み込み中か読み込み済みのチャンネルにだけ足す（ほかは開いたときに読む） */
export function receiveMessage(message: Message): void {
  indexChoiceMessage(message);
  const current = useChatStore.getState().logs[message.channelId];
  if (!current || message.seq < retainedStart(current)) return;
  patch(message.channelId, (log) => ({ messages: mergeMessages(log.messages, [message]) }));
}

/** message-updated: 読み込んである発言だけを差し替える（リアクションが付いた・外れた） */
export function receiveMessageUpdate(message: Message): void {
  const current = useChatStore.getState().logs[message.channelId];
  if (!current?.messages.some((item) => item.id === message.id)) return;
  patch(message.channelId, (log) => ({ messages: mergeMessages(log.messages, [message]) }));
}

/** 送信の失敗の伝え方: 理由が分かればそれを、分からなければ「もう一度お試しください」 */
function sendFailureMessage(error: unknown): string {
  const code = errorCode(error);
  if (code === null || code === 'internal') return tComposer('sendFailedRetry');
  return tComposer('sendFailed', { reason: errorMessage(error) });
}

/** 送信する（届いた画像の添付には手元のプレビューを当てておく）。失敗したら「再送信」つきで知らせる */
export async function sendMessage(
  channelId: string,
  content: string,
  attachments: readonly PendingAttachment[] = [],
): Promise<boolean> {
  try {
    const message = await chatApi.send(channelId, content, attachments.map(toAttachmentInput));
    message.attachments.forEach((attachment, index) => {
      const preview = attachments[index]?.preview;
      if (preview) primeAttachment(attachment.id, preview);
    });
    receiveMessage(message);
    return true;
  } catch (error) {
    notifyError(sendFailureMessage(error), {
      label: tComposer('resend'),
      run: () => void sendMessage(channelId, content, attachments),
    });
    return false;
  }
}
