import { chatApi, type LocalImage } from './api';
import { ImageCache, type ImageData, type ImageLease } from './model/imageCache';
import { isImageType } from './model/pendingAttachments';

const images = new ImageCache();
type Missing = Exclude<LocalImage, { status: 'ok' }>;
type Loaded = ImageData | Missing;
export type ImageResult = ImageLease | Missing;
const loading = new Map<string, Pending>();

function bytesOf(mime: string, base64: string) {
  if (!isImageType(mime) || !base64) throw new Error('Invalid image');
  const modern = Uint8Array as typeof Uint8Array & { fromBase64?: (value: string) => Uint8Array<ArrayBuffer> };
  if (modern.fromBase64) return modern.fromBase64(base64);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function imageData(mime: string, base64: string, bytes = bytesOf(mime, base64)): ImageData {
  const blob = new Blob([bytes], { type: mime });
  // 可視範囲から外れたことを検出できない環境では、従来の data URL 表示を使う。
  if (
    typeof IntersectionObserver === 'function' &&
    typeof URL.createObjectURL === 'function' &&
    typeof URL.revokeObjectURL === 'function'
  )
    return { blob };
  return { blob, dataUrl: `data:${mime};base64,${base64}` };
}

function attachmentData(dataUrl: string) {
  const header = /^data:(image\/\w+);base64,/i.exec(dataUrl);
  if (!header) throw new Error('Invalid image URL');
  return imageData(header[1]!.toLowerCase(), dataUrl.slice(header[0].length));
}

/** 送信成功後のプレビュー。画像の変換失敗を送信失敗として再送しない。 */
export function primeAttachment(attachmentId: string, dataUrl: string): void {
  try {
    images.prime('attachment:' + attachmentId, attachmentData(dataUrl));
  } catch {
    // 表示時に保存先から取得できる。
  }
}

/** 発言に添えたファイルを OS のファイラで表示する */
export function revealAttachment(messageId: string, attachmentId: string): Promise<null> {
  return chatApi.reveal(messageId, attachmentId);
}

/** 動画などの大きな中身の data URL。キャッシュしない（再生するたびに取る。大きな文字列を持ち続けない） */
export function fetchAttachment(messageId: string, attachmentId: string): Promise<string> {
  return chatApi.attachment(messageId, attachmentId);
}

interface Pending {
  result: Promise<Loaded>;
  users: number;
}

/** 読み込みだけを共有し、表示ごとに独立した解放口を渡す。 */
async function request(key: string, read: () => Promise<Loaded>, signal: AbortSignal) {
  let pending = loading.get(key);
  if (!pending) {
    pending = { result: read(), users: 0 };
    loading.set(key, pending);
  }
  pending.users++;
  const leave = () => {
    if (--pending.users === 0 && loading.get(key) === pending) loading.delete(key);
  };
  signal.addEventListener('abort', leave, { once: true });
  try {
    const loaded = await pending.result;
    if (signal.aborted) return;
    if ('blob' in loaded) return images.acquire(key, loaded);
    images.forget(key);
    return loaded;
  } finally {
    signal.removeEventListener('abort', leave);
    if (!signal.aborted) leave();
  }
}

export async function loadAttachment(messageId: string, attachmentId: string, signal: AbortSignal) {
  const key = 'attachment:' + attachmentId;
  const ready = images.peek(key);
  if (ready) return images.acquire(key, ready);
  return request(
    key,
    async () => {
      const dataUrl = await chatApi.attachment(messageId, attachmentId);
      return images.peek(key) ?? attachmentData(dataUrl);
    },
    signal,
  );
}

// IPC には更新時刻がない。再表示時には読み直し、同じ形式・同じ中身のときだけ Blob を再利用する。
async function readLocal(key: string, path: string, agentId: string | null): Promise<Loaded> {
  const result = await chatApi.localImage(path, agentId);
  if (result.status !== 'ok') return result;
  const { mime, base64 } = result;
  const bytes = bytesOf(mime, base64);
  if (!globalThis.crypto?.subtle) return imageData(mime, base64, bytes);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const revision = String.fromCharCode(...new Uint8Array(hash));
  const previous = images.peek(key);
  if (previous?.revision === revision && previous.blob.type === mime) return previous;
  return { ...imageData(mime, base64, bytes), revision };
}

export function loadLocalImage(path: string, agentId: string | null, signal: AbortSignal) {
  // Rust が解決する絶対パス、~/、作者の work 起点を混同せず、表記もそのまま残す。
  const key = JSON.stringify(['local', agentId, path]);
  return request(key, () => readLocal(key, path, agentId), signal);
}
