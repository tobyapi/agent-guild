import { create } from 'zustand';
import { getAllAgents } from '@/features/agents';
import { findA2uiBlock } from '@/shared/lib/a2uiBlock';
import { MESSAGE_PAGE_MAX } from '@/shared/lib/limits';
import { HUMAN_ID, SYSTEM_ID, type Message } from '@/shared/types/domain';
import { chatApi } from './api';
import {
  readChoiceQueuePreferences,
  writeChoiceQueuePreferences,
  type ChoiceQueuePreferences,
} from './choiceQueuePersistence';
import { choiceSource, findAnswers, readChoiceBlock } from './model/choiceRead';

export interface QueuedQuestion {
  messageId: string;
  channelId: string;
  authorId: string;
  seq: number;
  createdAt: number;
  summary: string;
  labels: string[];
}

interface QuestionReply {
  channelId: string;
  seq: number;
  content: string;
}

interface ChoiceQueueState extends ChoiceQueuePreferences {
  questions: ReadonlyMap<string, QueuedQuestion>;
  replies: ReadonlyMap<string, QuestionReply>;
  legacyAnswers: ReadonlyMap<string, number | null>;
  status: 'idle' | 'loading' | 'ready' | 'error';
}

export const useChoiceQueueStore = create<ChoiceQueueState>()(() => ({
  ...readChoiceQueuePreferences(),
  questions: new Map(),
  replies: new Map(),
  legacyAnswers: new Map(),
  status: 'idle',
}));

export function summarizeQuestion(beforeBlock: string): string {
  const limit = 220;
  const paragraphs = beforeBlock
    .split(/\r?\n[ \t]*\r?\n/u)
    .map((paragraph) => ({
      isList: paragraph
        .trim()
        .split(/\r?\n/u)
        .every((line) => /^[ \t]*(?:[-+*]|\d+\.)[ \t]+/u.test(line)),
      text: paragraph
        .replace(/^[ \t]*(?:#{1,6}[ \t]+|>+[ \t]*|[-+*][ \t]+|\d+\.[ \t]+)/gmu, '')
        .replace(/!?\[([^\]\n]*)\]\([^\n)]*\)/gu, '$1')
        .replace(/(\*{1,3}|_{1,3}|~~|`+)([^\n]+?)\1/gu, '$2')
        .replace(/[ \t]+#+[ \t]*$/gmu, '')
        .replace(/\s+/gu, ' ')
        .trim(),
    }))
    .filter(({ text }) => text);

  // 末尾に選択肢の説明が並ぶときは、その前の問いに先に字数を使う。
  const prose = paragraphs.findLastIndex(({ isList }) => !isList);
  const start = prose === -1 ? paragraphs.length - 1 : prose;
  let summary = paragraphs[start]?.text ?? '';
  const characters = Array.from(summary);
  if (characters.length > limit)
    return `…${characters
      .slice(1 - limit)
      .join('')
      .trimStart()}`;

  for (const { text } of paragraphs.slice(start + 1)) {
    const next = `${summary} ${text}`;
    if (Array.from(next).length > limit) return summary;
    summary = next;
  }
  for (const { text } of paragraphs.slice(0, start).reverse()) {
    const next = `${text} ${summary}`;
    if (Array.from(next).length > limit) break;
    summary = next;
  }
  return summary;
}

export function readQueuedQuestion(message: Message): QueuedQuestion | null {
  if (message.kind !== 'chat' || message.authorId === HUMAN_ID || message.authorId === SYSTEM_ID) return null;
  const source = choiceSource(message);
  const found = findA2uiBlock(source);
  if (found.kind !== 'one') return null;
  const read = readChoiceBlock(found.block.body, found.block.closed);
  if (read.kind !== 'buttons') return null;
  const summary = summarizeQuestion(source.split(/\r?\n/u).slice(0, found.block.start).join('\n'));
  return {
    messageId: message.id,
    channelId: message.channelId,
    authorId: message.authorId,
    seq: message.seq,
    createdAt: message.createdAt,
    summary,
    labels: read.labels,
  };
}

function indexMessages(messages: readonly Message[], state: ChoiceQueueState) {
  const questions = new Map(state.questions);
  const replies = new Map(state.replies);
  for (const message of messages) {
    if (message.authorId === HUMAN_ID && message.replyToId !== null) {
      const existing = replies.get(message.replyToId);
      if (!existing || message.seq < existing.seq) {
        replies.set(message.replyToId, { channelId: message.channelId, seq: message.seq, content: message.content });
      }
      continue;
    }
    const question = readQueuedQuestion(message);
    if (question) questions.set(question.messageId, question);
  }
  return { questions, replies };
}

/** まだ開いたことのないチャンネルでも、新着からキューを更新する。 */
export function indexChoiceMessage(message: Message): void {
  if (message.authorId === HUMAN_ID ? message.replyToId === null : !message.content.toLowerCase().includes('a2ui'))
    return;
  useChoiceQueueStore.setState((state) => indexMessages([message], state));
}

async function fetchChoiceHistory(legacyBeforeMs: number): Promise<Map<string, Message[]>> {
  const byChannel = new Map<string, Message[]>();
  let before: number | null = null;
  for (;;) {
    const page = await chatApi.choiceActivity(before, legacyBeforeMs, MESSAGE_PAGE_MAX);
    for (const message of page.toReversed()) {
      const messages = byChannel.get(message.channelId) ?? [];
      messages.push(message);
      byChannel.set(message.channelId, messages);
    }
    const first = page[0];
    if (!first || page.length < MESSAGE_PAGE_MAX) return byChannel;
    before = first.seq;
  }
}

export async function loadChoiceQueue(): Promise<void> {
  const preferences = useChoiceQueueStore.getState();
  if (preferences.status === 'loading' || preferences.status === 'ready') return;
  try {
    writeChoiceQueuePreferences(preferences);
  } catch {
    // 発言からキューを作る処理は、端末へ設定を書けない場合も続ける。
  }
  useChoiceQueueStore.setState({ status: 'loading' });
  try {
    const { legacyBeforeMs } = preferences;
    const byChannel = await fetchChoiceHistory(legacyBeforeMs);
    const names = new Map(getAllAgents().map((agent) => [agent.id, agent.name]));
    const legacyAnswers = new Map<string, number | null>();
    for (const descending of byChannel.values()) {
      const answers = findAnswers(descending.reverse(), (id) => names.get(id) ?? '', legacyBeforeMs);
      for (const [id, picked] of answers) legacyAnswers.set(id, picked);
    }
    useChoiceQueueStore.setState((state) => {
      const messages = Array.from(byChannel.values()).flat();
      return { ...indexMessages(messages, state), legacyAnswers, status: 'ready' };
    });
  } catch {
    useChoiceQueueStore.setState({ status: 'error' });
  }
}

export function pickedAnswer(
  state: Pick<ChoiceQueueState, 'replies' | 'legacyAnswers'>,
  question: Pick<QueuedQuestion, 'messageId' | 'channelId' | 'labels'>,
): number | null | undefined {
  const reply = state.replies.get(question.messageId);
  if (reply?.channelId !== question.channelId) return state.legacyAnswers.get(question.messageId);
  // エージェント名には空白を使えない。改名後も送信時の名前を除いたラベルで照合できる。
  const index = question.labels.indexOf(reply.content.replace(/^@\S+ /u, ''));
  return index === -1 ? null : index;
}

export function closeQueuedQuestion(messageId: string): boolean {
  const state = useChoiceQueueStore.getState();
  const question = state.questions.get(messageId);
  if (!question || state.closed.has(messageId) || pickedAnswer(state, question) !== undefined) return false;
  const closed = new Set(state.closed).add(messageId);
  writeChoiceQueuePreferences({ legacyBeforeMs: state.legacyBeforeMs, closed });
  useChoiceQueueStore.setState({ closed });
  return true;
}
