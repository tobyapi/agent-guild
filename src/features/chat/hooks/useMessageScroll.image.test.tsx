// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useMessageScroll } from './useMessageScroll';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// 最初の画像が縮むと、ブラウザは古い scrollTop が新しい末尾を越えないように丸める。
function imageList() {
  const scroller = document.createElement('div');
  const content = document.createElement('div');
  const start = document.createElement('div');
  scroller.append(content);
  content.append(start);
  const heights = Array<number>(30).fill(100);
  const height = () => heights.reduce((total, n) => total + n, 0);
  const rows = heights.map((_, index) => {
    const row = document.createElement('div');
    row.dataset.row = String(index);
    row.getBoundingClientRect = () => new DOMRect(0, 0, 300, heights[index]);
    content.append(row);
    return { type: 'head' as const, key: String(index) };
  });
  content.append(document.createElement('div'));
  let top = 0;
  Object.defineProperties(scroller, {
    clientHeight: { value: 200 },
    scrollHeight: { get: height },
    scrollTop: {
      get: () => top,
      set: (y: number) => {
        top = Math.min(y, height() - 200);
      },
    },
  });
  start.getBoundingClientRect = () => new DOMRect(0, -top, 300, 0);
  content.getBoundingClientRect = () => {
    if (!content.style.minBlockSize) top = Math.min(top, height() - 200);
    return new DOMRect(0, 0, 300, height());
  };
  let resize!: () => void;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(run: () => void) {
        resize = run;
      }
      observe() {}
      disconnect() {}
    },
  );
  const { result } = renderHook(() =>
    useMessageScroll({
      scrollerRef: { current: scroller },
      contentRef: { current: content },
      rows,
      messages: [],
      canLoadOlder: false,
      onLoadOlder: vi.fn(),
    }),
  );
  return { scroller, heights, resized: () => act(() => resize()), scroll: () => act(() => result.current.onScroll()) };
}

it('末尾へ自動移動した通知が画像の伸長後に届いても追従を維持する', () => {
  const { scroller, heights, resized, scroll } = imageList();
  expect(scroller.scrollTop).toBe(2800);
  heights[29] = 196;
  scroll();
  resized();
  expect(scroller.scrollTop).toBe(2896);
});

it('画像の行が縮み末尾で丸められても、縮む前に見ていた行を基準に補正する', () => {
  const { scroller, heights, resized, scroll } = imageList();
  scroller.scrollTop = 2600;
  scroll();
  heights.fill(40, 0, 10);
  resized();
  expect(scroller.scrollTop).toBe(2000);
});
