// 記憶の手帳（エージェントの記憶とチャンネルの黒板）。規則は Rust の memory/ と同じ（本文は改行なしの1〜300文字、
// 重要度1〜5、刻印は容量まで、黒板は容量を超えたら古いものから消す）。規則に合わない変更は Rust と同じく field なしの
// validation で断り、変えたら memory-changed を流す。
import type { MemoryCard, MemoryCardInput, MemoryCardPatch } from '@/shared/types/domain';
import { fail, requireAgent, requireChannel } from '../runtime';
import type { MockCore } from '../runtime';
import { promptChars } from '../seedMemory';
import type { HandlerGroup } from './types';

type MemoryCommandName =
  'get_memory_ledger' | 'list_board' | 'add_memory' | 'update_memory' | 'delete_memory' | 'forget_memory_topic';

const LIMITS = { coreLimit: 1200, episodeLimit: 1800, boardLimit: 800, memoryFileLimit: 4000 };
const BODY_MAX = 300;
const TOPIC_MIN = 2;

const cardsOf = (core: MockCore): MemoryCard[] => (core.state.memory ??= []);
const active = (card: MemoryCard) => card.archivedAt === null;

function checkedBody(body: string): string {
  const trimmed = body.trim();
  const length = [...trimmed].length;
  if (length < 1 || length > BODY_MAX || /\p{Cc}/u.test(trimmed)) {
    fail('validation', '記憶は改行なしの1〜300文字で入力してください');
  }
  return trimmed;
}

function checkedImportance(importance: number): number {
  if (!Number.isInteger(importance) || importance < 1 || importance > 5) {
    fail('validation', '重要度は1〜5で指定してください');
  }
  return importance;
}

/**
 * 刻印の容量（Rust の ensure_budget と同じ数え方）: 1回に渡るのは全体の刻印と1つのチャンネルの刻印なので、
 * 全体の合計 + いちばん多いチャンネルの合計が上限を超えたら断る
 */
function ensureCoreFits(core: MockCore, card: MemoryCard): void {
  if (card.kind !== 'core' || !active(card)) return;
  const mine = cardsOf(core).filter(
    (other) => other.kind === 'core' && active(other) && other.agentId === card.agentId && other.id !== card.id,
  );
  const sums = new Map<string | null, number>();
  for (const other of [...mine, card]) sums.set(other.channelId, (sums.get(other.channelId) ?? 0) + other.chars);
  const widestChannel = Math.max(0, ...[...sums].filter(([channelId]) => channelId !== null).map(([, n]) => n));
  if ((sums.get(null) ?? 0) + widestChannel > LIMITS.coreLimit)
    fail('validation', '刻印の容量を超えます。ほかの刻印を外すか、短くしてください');
}

/** 黒板は容量を超えたら古いものから消す */
function trimBoard(core: MockCore, channelId: string): void {
  const all = cardsOf(core);
  const board = all.filter((card) => card.kind === 'board' && card.channelId === channelId);
  let total = board.reduce((sum, card) => sum + card.chars, 0);
  for (const oldest of board) {
    if (total <= LIMITS.boardLimit) break;
    all.splice(all.indexOf(oldest), 1);
    total -= oldest.chars;
  }
}

function announce(core: MockCore, card: MemoryCard): void {
  const board = card.kind === 'board';
  core.bus.emit('memory-changed', { agentId: board ? null : card.agentId, channelId: board ? card.channelId : null });
}

function newCard(core: MockCore, input: MemoryCardInput): MemoryCard {
  const board = input.kind === 'board';
  if (board && input.channelId === null) fail('validation', '黒板に書くチャンネルを選んでください');
  if (!board && input.agentId === null) fail('validation', '記憶の持ち主を選んでください');
  if (input.agentId !== null && !board) requireAgent(core, input.agentId);
  if (input.channelId !== null) requireChannel(core, input.channelId);
  const body = checkedBody(input.body);
  const id = cardsOf(core).reduce((max, card) => Math.max(max, card.id), 0) + 1;
  return {
    id,
    // 黒板に人間が書いたものは持ち主を付けない
    agentId: board ? null : input.agentId,
    channelId: input.channelId,
    kind: input.kind,
    class: input.class,
    importance: checkedImportance(input.importance),
    body,
    chars: promptChars(id, body),
    createdAt: core.env.now(),
    recallCount: 0,
    lastRecalledAt: null,
    archivedAt: null,
  };
}

/** 種類（刻印 ⇄ エピソード）と範囲（全体 ⇄ チャンネル）の変更。黒板はどちらも変えられない */
function placed(core: MockCore, card: MemoryCard, patch: MemoryCardPatch): Pick<MemoryCard, 'kind' | 'channelId'> {
  const { kind, scope } = patch;
  const moved = kind !== null && kind !== card.kind;
  if (moved && (card.kind === 'board' || kind === 'board')) {
    fail('validation', '黒板とほかの記憶は入れ替えられません');
  }
  if (scope !== null && card.kind === 'board') fail('validation', '黒板の範囲は変えられません');
  const channelId = scope?.type === 'channel' ? requireChannel(core, scope.channelId).id : null;
  return { kind: moved ? kind : card.kind, channelId: scope === null ? card.channelId : channelId };
}

function patched(core: MockCore, card: MemoryCard, patch: MemoryCardPatch): MemoryCard {
  const body = patch.body === null ? card.body : checkedBody(patch.body);
  const archivedAt = patch.archived ? core.env.now() : null;
  return {
    ...card,
    ...placed(core, card, patch),
    body,
    importance: patch.importance === null ? card.importance : checkedImportance(patch.importance),
    class: patch.class ?? card.class,
    archivedAt: patch.archived === null ? card.archivedAt : archivedAt,
    chars: promptChars(card.id, body),
  };
}

export const memoryHandlers: HandlerGroup<MemoryCommandName> = {
  get_memory_ledger({ agentId }, runtime) {
    requireAgent(runtime, agentId);
    const cards = cardsOf(runtime).filter((card) => card.agentId === agentId && card.kind !== 'board');
    return { cards: structuredClone(cards), ...LIMITS, memoryFileChars: 0 };
  },

  list_board({ channelId }, runtime) {
    requireChannel(runtime, channelId);
    return structuredClone(cardsOf(runtime).filter((card) => card.kind === 'board' && card.channelId === channelId));
  },

  add_memory({ input }, runtime) {
    const card = newCard(runtime, input);
    ensureCoreFits(runtime, card);
    cardsOf(runtime).push(card);
    if (card.kind === 'board' && card.channelId !== null) trimBoard(runtime, card.channelId);
    announce(runtime, card);
    return { ...card };
  },

  update_memory({ id, patch }, runtime) {
    const cards = cardsOf(runtime);
    const index = cards.findIndex((card) => card.id === id);
    const current = cards[index] ?? fail('not_found', '記憶が見つかりません');
    const next = patched(runtime, current, patch);
    ensureCoreFits(runtime, next);
    cards[index] = next;
    if (next.kind === 'board' && next.channelId !== null) trimBoard(runtime, next.channelId);
    announce(runtime, next);
    return { ...next };
  },

  delete_memory({ id }, runtime) {
    const cards = cardsOf(runtime);
    const index = cards.findIndex((card) => card.id === id);
    const [removed] = index < 0 ? [] : cards.splice(index, 1);
    announce(runtime, removed ?? fail('not_found', '記憶が見つかりません'));
    return null;
  },

  forget_memory_topic({ agentId, topic }, runtime) {
    requireAgent(runtime, agentId);
    const word = topic.trim();
    if ([...word].length < TOPIC_MIN) fail('validation', '忘れる話題は2文字以上で入力してください');
    const cards = cardsOf(runtime);
    const kept = cards.filter((card) => card.agentId !== agentId || card.kind === 'board' || !card.body.includes(word));
    const removed = cards.length - kept.length;
    runtime.state.memory = kept;
    if (removed > 0) runtime.bus.emit('memory-changed', { agentId, channelId: null });
    return removed;
  },
};
