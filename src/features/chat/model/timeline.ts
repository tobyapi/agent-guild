// メッセージ一覧を画面の並び（日付の区切り・システム発言・同じ人の連続投稿のまとまり）に組み立てる。
// まとめる条件（docs/ui-design.md §5.4）: 同じ発言者・同じ kind（chat 同士か、途中経過同士）・5 分以内・同じ日。
// 自発投稿とエラー発言は札を見せるため、必ず新しいまとまりを始める。途中経過のあとの返答（chat）も新しいまとまりにする。
import { isSameDay, localTimeZone } from '@/shared/lib/time';
import type { Message, MessageKind } from '@/shared/types/domain';
import { isAppend } from './messages';

/** 同じ人の連続投稿をひとまとめにする間隔 */
export const GROUP_WINDOW_MS = 5 * 60 * 1000;

/** 続けてまとめてよい種類（同じ種類同士だけまとめる） */
const GROUPABLE: ReadonlySet<MessageKind> = new Set<MessageKind>(['chat', 'progress']);

export type TimelineItem =
  | { type: 'day'; key: string; at: number }
  | { type: 'system'; key: string; message: Message }
  | { type: 'group'; key: string; authorId: string; kind: MessageKind; messages: Message[] };

type GroupItem = Extract<TimelineItem, { type: 'group' }>;

function continuesGroup(group: GroupItem, message: Message): boolean {
  const tail = group.messages.at(-1);
  if (!tail || group.kind !== message.kind || !GROUPABLE.has(message.kind) || group.authorId !== message.authorId)
    return false;
  return isSameDay(tail.createdAt, message.createdAt) && message.createdAt - tail.createdAt <= GROUP_WINDOW_MS;
}

/** messages は表示順（seq の昇順）で渡す。breaksGroup が真の発言は、見出しを出すために必ず新しいまとまりを始める */
export function buildTimeline(
  messages: readonly Message[],
  breaksGroup: (message: Message) => boolean = () => false,
): TimelineItem[] {
  const items: TimelineItem[] = [];
  let previous: Message | undefined;
  for (const message of messages) {
    if (!previous || !isSameDay(previous.createdAt, message.createdAt)) {
      items.push({ type: 'day', key: `day-${message.id}`, at: message.createdAt });
    }
    const last = items.at(-1);
    if (message.kind === 'system') {
      items.push({ type: 'system', key: message.id, message });
    } else if (last?.type === 'group' && continuesGroup(last, message) && !breaksGroup(message)) {
      last.messages.push(message);
    } else {
      items.push({
        type: 'group',
        key: message.id,
        authorId: message.authorId,
        kind: message.kind,
        messages: [message],
      });
    }
    previous = message;
  }
  return items;
}

export type TimelineRow =
  Exclude<TimelineItem, { type: 'group' }> | { type: 'head' | 'tail'; key: string; message: Message };

// まとまりを判定してから1行ずつにする。表示範囲の先頭でも、続きの発言に見出しを付けない。
function toRows(items: TimelineItem[]) {
  const rows: TimelineRow[] = [];
  for (const item of items) {
    if (item.type !== 'group') rows.push(item);
    else item.messages.forEach((message, i) => rows.push({ type: i ? 'tail' : 'head', key: message.id, message }));
  }
  return rows;
}

/** 末尾への追加なら、直前の1件から日付・連投の境界を判定する。割り振りの変更時は作り直す。 */
export function createTimelineRows(breaksGroup: (message: Message) => boolean) {
  let previous: { messages: readonly Message[]; rows: TimelineRow[]; timeZone: string } | undefined;
  return (messages: readonly Message[], timeZone = localTimeZone()) => {
    let rows: TimelineRow[];
    // 現在の時差が同じ地域でも、過去の発言の日付は夏時間などで変わり得る。
    if (previous && previous.timeZone === timeZone && isAppend(previous.messages, messages)) {
      const tail = messages.slice(previous.messages.length - 1);
      // 先頭の日付と直前の発言は既存の行を使う（直前の発言が連投の続きでも見出しに戻さない）。
      rows = previous.rows.concat(toRows(buildTimeline(tail, breaksGroup)).slice(2));
    } else {
      rows = toRows(buildTimeline(messages, breaksGroup));
    }
    previous = { messages, rows, timeZone };
    return rows;
  };
}
