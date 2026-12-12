import { useCallback, useEffect, useMemo, useState, type SyntheticEvent } from 'react';
import { loadAttachment, type ImageResult } from '../attachmentStore';
import { isWindowBlur } from './windowBlur';

type Read = (signal: AbortSignal) => Promise<ImageResult | undefined>;

function useNearby<T extends HTMLElement>() {
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');
  const ref = useCallback((node: T | null) => {
    if (!node || typeof IntersectionObserver === 'undefined') return;
    // 画面全体を基準にすると、一覧の overflow で先読み用の余白が切れる。
    const root = node.closest('[role="log"]')?.parentElement ?? null;
    let observing = true;
    let outside = false;
    // PageUp で画面外に出たボタンは、次のキーも一覧に届くようフォーカスが外れるまで残す。
    const onFocusOut = (event: FocusEvent) => {
      if (isWindowBlur(event)) return;
      const { relatedTarget } = event;
      if (relatedTarget instanceof Node && node.contains(relatedTarget)) return;
      if (outside) setNear(false);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        if (!observing) return;
        outside = !entries.at(-1)!.isIntersecting;
        if (outside && node.contains(document.activeElement)) return;
        setNear(!outside);
      },
      { root, rootMargin: '256px 0px' },
    );
    node.addEventListener('focusout', onFocusOut);
    observer.observe(node);
    return () => {
      observing = false;
      node.removeEventListener('focusout', onFocusOut);
      observer.disconnect();
    };
  }, []);
  return { ref, near };
}

export function useImageSrc<T extends HTMLElement>(read: Read, onError?: (error: unknown) => void, revision?: string) {
  const { ref, near } = useNearby<T>();
  const [retry, setRetry] = useState(0);
  const source = useMemo(() => ({ read, revision, retry }), [read, revision, retry]);
  const [expanded, setExpanded] = useState<typeof source | null>(null);
  const open = expanded === source;
  const active = near || open;
  // 再訪でも前回の解放済み URL を一瞬表示しないように、表示のたびに区別する。
  const visit = useMemo(() => (active ? { source } : null), [active, source]);
  const [state, setState] = useState<{ visit: typeof visit; src: string | null; status: ImageResult['status'] }>();
  const [size, setSize] = useState<{ width: number; height: number }>();

  useEffect(() => {
    if (!visit) return;
    const controller = new AbortController();
    const { signal } = controller;
    let release: (() => void) | undefined;
    void visit.source.read(signal).then(
      (image) => {
        if (!image) return;
        if (image.status === 'ok') release = image.release;
        if (signal.aborted) release?.();
        else setState({ visit, src: image.status === 'ok' ? image.src : null, status: image.status });
      },
      (error: unknown) => {
        if (signal.aborted) return;
        setState({ visit, src: null, status: 'unsupported' });
        onError?.(error);
      },
    );
    return () => {
      controller.abort();
      release?.();
    };
  }, [visit, onError]);

  const current = state?.visit === visit ? state : undefined;
  return {
    // 拡大中は監視を止め、Dialog がフォーカスを戻すまで元のボタンを残す。
    // 閉じて監視を再開すると、復帰先の位置で表示範囲を判定し直す。
    ref: open ? undefined : ref,
    src: current?.src ?? null,
    status: current?.status,
    open,
    expand: () => setExpanded(source),
    close: () => setExpanded(null),
    retry: () => setRetry((count) => count + 1),
    // 画面外で画像を外しても行の高さや折り返しを保つ。
    size,
    measure: ({ currentTarget: { width, height } }: SyntheticEvent<HTMLImageElement>) => setSize({ width, height }),
  };
}

export function useAttachmentSrc(messageId: string, attachmentId: string) {
  const read = useCallback(
    (signal: AbortSignal) => loadAttachment(messageId, attachmentId, signal),
    [messageId, attachmentId],
  );
  return useImageSrc<HTMLButtonElement>(read);
}
