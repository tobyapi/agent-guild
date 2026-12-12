// 発言へ移って一度だけ光らせる（タスクのカードの「結果を見る」「まとめを見る」、見出しの「↩ 割り振りの結果」から）。
// 光らせ方は docs/ui-design.md §5.13: 地を --accent-soft にしてから --duration-slow で戻す（CSS の transition。keyframes は使わない）
import { useLayoutEffect, type RefObject } from 'react';
import { create } from 'zustand';
import { notifyInfo } from '@/shared/ui';
import { t } from './i18n';

/** 光った地を見せておく時間と、戻ったあとに印を外すまでの時間（ms） */
const GLOW_MS = 700;
const FADE_MS = 700;

/** on: 地を光らせた / fade: 戻している（transition で --duration-slow） */
export type HighlightPhase = 'on' | 'fade';

interface JumpState {
  target: string | null;
  queuedJump: { channelId: string; messageId: string } | null;
  highlight: { messageId: string; phase: HighlightPhase } | null;
}

export const useJumpStore = create<JumpState>()(() => ({ highlight: null, queuedJump: null, target: null }));

const timers: Array<ReturnType<typeof setTimeout>> = [];

/** 発言の要素の id（スクロール先を探す） */
export function messageElementId(messageId: string): string {
  return `message-${messageId}`;
}

const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** その発言までスクロールして光らせる。まだ読み込んでいない発言なら、その旨を知らせる */
export function jumpToMessage(messageId: string): void {
  useJumpStore.setState({ target: messageId });
}

const moves = new WeakMap<HTMLElement, AbortController>();
export const cancelJump = (scroller: HTMLElement) => moves.get(scroller)?.abort();
export const isJumping = (scroller: HTMLElement) => moves.has(scroller);

// 移動途中に通った長文や画像が実測されると、出発時に見積もった行の中心がずれる。
// スクロールが静まったら実測位置で仕上げる。利用者が操作を始めた場合は追わない。
function center(scroller: HTMLElement, element: HTMLElement) {
  cancelJump(scroller);
  const move = new AbortController();
  moves.set(scroller, move);
  const { signal } = move;
  signal.addEventListener('abort', () => moves.delete(scroller), { once: true });
  for (const event of ['wheel', 'touchstart', 'keydown', 'pointerdown']) {
    scroller.addEventListener(event, () => move.abort(), { signal, passive: true });
  }
  element.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  let previous = scroller.scrollTop,
    still = 0,
    attempts = 0;
  function settle() {
    if (signal.aborted) return;
    if (!scroller.contains(element) || !element.isConnected) return move.abort();
    still = previous === scroller.scrollTop ? still + 1 : 0;
    previous = scroller.scrollTop;
    if (still >= 3) {
      const rect = element.getBoundingClientRect();
      const offset = rect.top - scroller.getBoundingClientRect().top + (rect.height - scroller.clientHeight) / 2;
      if (Math.abs(offset) <= 0.5 || attempts >= 3) return move.abort();
      element.scrollIntoView({ block: 'center', behavior: 'instant' });
      attempts++;
      still = 0;
    }
    requestAnimationFrame(settle);
  }
  requestAnimationFrame(settle);
}

function reveal(messageId: string, scroller: HTMLElement): void {
  const element = document.getElementById(messageElementId(messageId));
  if (!element) {
    notifyInfo(t('notLoaded'));
    return;
  }
  center(scroller, element);
  timers.splice(0).forEach(clearTimeout);
  useJumpStore.setState({ highlight: { messageId, phase: 'on' } });
  timers.push(
    setTimeout(() => useJumpStore.setState({ highlight: { messageId, phase: 'fade' } }), GLOW_MS),
    setTimeout(() => useJumpStore.setState({ highlight: null }), GLOW_MS + FADE_MS),
  );
}

// 一覧が対象を描画したあとで DOM を探す。タスクのリンクと別室からの質問で同じ順序にする。
export function useQueuedJump(channelId: string, scrollerRef: RefObject<HTMLElement | null>) {
  const { queuedJump, target, highlight } = useJumpStore();
  const queued = queuedJump?.channelId === channelId;
  const messageId = queued ? queuedJump.messageId : target;
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (messageId === null || !scroller) return;
    useJumpStore.setState(queued ? { queuedJump: null, target: null } : { target: null });
    reveal(messageId, scroller);
  }, [messageId, queued, scrollerRef]);
  return { target: messageId ?? highlight?.messageId, highlight };
}
