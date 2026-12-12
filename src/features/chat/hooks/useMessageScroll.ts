import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { HUMAN_ID, type Message } from '@/shared/types/domain';
import { cancelJump, isJumping } from '../jump';

const STICK_PX = 48;
const LOAD_PX = 160;
type Row = { key: string; type: 'day' | 'system' | 'head' | 'tail' };
type Range = { first?: string; count: number };
interface Options {
  scrollerRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
  rows: Row[];
  messages: readonly Message[];
  canLoadOlder: boolean;
  onLoadOlder: () => void;
}

// 余白を含む各行の開始位置。末尾に一覧の終点も持たせる。
interface Layout {
  rows: Row[];
  offsets: number[];
  viewport: number;
}

function rowAt(offsets: number[], y: number) {
  let lo = 0,
    hi = offsets.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (offsets[mid + 1]! <= y) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function bounds(rows: Row[], current: Range | undefined) {
  const count = current?.count ?? 40;
  const start = Math.max(
    0,
    current?.first === undefined ? rows.length - count : rows.findIndex((r) => r.key === current.first),
  );
  return { start, end: Math.min(rows.length, start + count) };
}

function ownMessage(last: Message | undefined, seen: number) {
  return last?.authorId === HUMAN_ID && last.seq > seen;
}

function resized(before: Layout | null, current: Layout) {
  if (!before || before.rows !== current.rows || before.viewport !== current.viewport) return true;
  return before.offsets.at(-1) !== current.offsets.at(-1);
}

function followBottom(scroller: HTMLElement) {
  scroller.scrollTop = scroller.scrollHeight;
  return scroller.scrollTop;
}

function nextRange({ rows, offsets, viewport }: Layout, y: number, current: Range | undefined) {
  if (!viewport) return;
  const { start, end } = bounds(rows, current);
  // 上下に1画面ずつ余分に描き、半画面以上残っている間は React を更新しない。
  if (
    (!start || offsets[start]! <= y - viewport / 2) &&
    (end >= rows.length || offsets[end]! >= y + viewport * 1.5) &&
    end - start <= 80
  )
    return;
  const first = rowAt(offsets, y - viewport);
  const last = Math.min(rows.length, rowAt(offsets, y + viewport * 2) + 1);
  return { first: last < rows.length ? rows[first]?.key : undefined, count: last - first };
}

// 読んでいた発言の上で画像などが伸縮した分だけ補正。途中の行を読んでいるときはその行の先頭を固定する。
function correction(before: Layout, after: Layout, y: number) {
  const i = rowAt(before.offsets, y);
  const key = before.rows[i]?.key;
  if (!key || y < before.offsets[0]!) return 0;
  const index = after.rows[i]?.key === key ? i : after.rows.findIndex((row) => row.key === key);
  return index < 0 ? 0 : after.offsets[index]! - before.offsets[i]!;
}

function preserveHeight(content: HTMLElement, scroller: HTMLElement) {
  // 行の入れ替え途中も前回の高さを確保し、余白を付け直すまで scrollTop が丸められないようにする。
  content.style.minBlockSize = '';
  const height = content.getBoundingClientRect().height;
  if (height > scroller.clientHeight) content.style.minBlockSize = height + 'px';
}

function createLayout() {
  const heights = new Map<string, number>();
  const estimates = new Map<Row['type'], number>();
  return (rows: Row[], content: HTMLElement, scroller: HTMLElement) => {
    const nodes = Array.from(content.querySelectorAll<HTMLElement>(':scope > [data-row]'));
    const viewport = scroller.clientHeight;
    const origin =
      content.firstElementChild!.getBoundingClientRect().bottom -
      scroller.getBoundingClientRect().top +
      scroller.scrollTop;
    for (const node of nodes) {
      const row = rows[Number(node.dataset.row)]!;
      const height = node.getBoundingClientRect().height;
      if (height > 0) {
        heights.set(row.key, height);
        estimates.set(row.type, Math.min(estimates.get(row.type) ?? Infinity, height));
      }
    }
    const offsets = [origin];
    for (const row of rows) offsets.push(offsets.at(-1)! + (heights.get(row.key) ?? estimates.get(row.type) ?? 64));
    // ピン留めされた移動先や操作中の行も、前後の行と同じ順で配置する。
    let previous = origin;
    for (const node of nodes) {
      const i = Number(node.dataset.row);
      const gap = offsets[i]! - previous;
      node.style.marginBlockStart = gap ? gap + 'px' : '';
      previous = offsets[i + 1]!;
    }
    const bottom = content.lastElementChild as HTMLElement;
    bottom.style.height = offsets.at(-1)! - previous + 'px';
    return { rows, offsets, viewport };
  };
}

/** チャンネルごとに実測値を持つ。末尾・自分の新着では追従し、遡り時は読んでいた位置を保つ。 */
export function useMessageScroll({ scrollerRef, contentRef, rows, messages, canLoadOlder, onLoadOlder }: Options) {
  const stick = useRef(true);
  const autoBottom = useRef<number | null>(null);
  const anchor = useRef<{ firstId: string | undefined; fromBottom: number } | null>(null);
  const lastSeen = useRef(0);
  const last = messages.at(-1);
  const lastSeq = last?.seq ?? 0;
  const [seenSeq, setSeenSeq] = useState(lastSeq);
  const [atBottom, setAtBottom] = useState(true);
  const [range, setRange] = useState<Range>();
  const layout = useRef<Layout | null>(null);
  const [measure] = useState(createLayout);
  function update(y: number) {
    const next = layout.current && nextRange(layout.current, y, range);
    if (next && (next.first !== range?.first || next.count !== range?.count)) setRange(next);
  }
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const content = contentRef.current;
    if (!scroller || !content) return;
    const sync = () => {
      // 高さの縮小でブラウザが scrollTop を丸める前の座標を基準にする。
      const top = scroller.scrollTop;
      const before = layout.current;
      const current = measure(rows, content, scroller);
      preserveHeight(content, scroller);
      layout.current = current;
      const own = ownMessage(last, lastSeen.current);
      lastSeen.current = lastSeq;
      const pending = anchor.current;
      if (pending && pending.firstId !== messages[0]?.id) {
        scroller.scrollTop = scroller.scrollHeight - pending.fromBottom;
        anchor.current = null;
      } else if (own) {
        cancelJump(scroller);
        autoBottom.current = followBottom(scroller);
      } else if (isJumping(scroller)) {
        // 移動中に scrollTop を書くと滑らかなスクロールが中断される。
        return update(scroller.scrollTop);
      } else if (stick.current) {
        if (resized(before, current)) autoBottom.current = followBottom(scroller);
      } else if (before) {
        const shift = correction(before, current, top);
        if (shift) scroller.scrollTop = top + shift;
      }
      update(scroller.scrollTop);
    };
    sync();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(sync);
    observer.observe(scroller);
    for (const child of content.children) observer.observe(child);
    return () => observer.disconnect();
  });
  function requestOlder() {
    const scroller = scrollerRef.current;
    if (!scroller || !canLoadOlder) return;
    anchor.current = { firstId: messages[0]?.id, fromBottom: scroller.scrollHeight - scroller.scrollTop };
    onLoadOlder();
  }
  function onScroll() {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    // 自動移動の通知までに後着画像が伸びても、手動の遡りと取り違えない。
    const bottom =
      autoBottom.current === scroller.scrollTop ||
      scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < STICK_PX;
    autoBottom.current = null;
    stick.current = bottom;
    setAtBottom(bottom);
    if (bottom) setSeenSeq(lastSeq);
    if (scroller.scrollTop < LOAD_PX) requestOlder();
    update(scroller.scrollTop);
  }
  function jumpToBottom() {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    cancelJump(scroller);
    scroller.scrollTo({ top: scroller.scrollHeight });
  }
  return { range: bounds(rows, range), onScroll, requestOlder, jumpToBottom, showJump: !atBottom && lastSeq > seenSeq };
}
