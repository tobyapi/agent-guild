import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chatApi } from './api';
import { fetchAttachment, loadAttachment, loadLocalImage, primeAttachment } from './attachmentStore';
import { ImageCache } from './model/imageCache';

vi.mock('./api', () => ({ chatApi: { attachment: vi.fn(), localImage: vi.fn() } }));

const signal = () => new AbortController().signal;
const sample = 'data:image/png;base64,YWJj';
const local = { status: 'ok', mime: 'image/png', base64: 'YWJj' } as const;
let serial = 0;
const create = vi.fn((blob: Blob) => 'blob:test-' + blob.size + '-' + ++serial);
const revoke = vi.fn();

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', class {});
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    if (!(blob instanceof Blob)) throw new Error('expected Blob');
    return create(blob);
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revoke);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it('同時取得は1回で、最後の終了でだけ URL を破棄し、再訪では Blob を再利用する', async () => {
  vi.mocked(chatApi.attachment).mockResolvedValue(sample);
  const show = () => loadAttachment('m', 'shared', signal());
  const [one, two] = await Promise.all([show(), show()]);
  if (one?.status !== 'ok' || two?.status !== 'ok') throw new Error('missing');
  expect(one.src).toBe(two.src);
  one.release();
  one.release();
  expect(revoke).not.toHaveBeenCalled();
  two.release();
  expect(revoke).toHaveBeenCalledExactlyOnceWith(two.src);
  const next = await show();
  if (next?.status !== 'ok') throw new Error('missing');
  expect(next.src).not.toBe(one.src);
  expect(create.mock.calls[0]![0]).toBe(create.mock.calls[1]![0]);
  expect(create.mock.calls[0]![0].size).toBe(3);
  next.release();
  expect(chatApi.attachment).toHaveBeenCalledExactlyOnceWith('m', 'shared');
  expect(revoke).toHaveBeenCalledTimes(2);
});

it('プレビューを優先し、送信成功後の不正なプレビューは無視する。動画を残さない', async () => {
  primeAttachment('prime', sample);
  primeAttachment('broken', 'data:image/svg+xml;base64,YWJj');
  expect(create).not.toHaveBeenCalled();
  const first = await loadAttachment('m', 'prime', signal());
  if (first?.status !== 'ok') throw new Error('missing');
  first.release();
  expect(chatApi.attachment).not.toHaveBeenCalled();
  vi.mocked(chatApi.attachment).mockResolvedValue(sample);
  const fallback = await loadAttachment('m', 'broken', signal());
  if (fallback?.status !== 'ok') throw new Error('missing');
  fallback.release();
  await fetchAttachment('m', 'v');
  await fetchAttachment('m', 'v');
  expect(chatApi.attachment).toHaveBeenCalledTimes(3);
});

it('古い取得が終わる前の離脱・再訪で、古い結果から URL を作らない', async () => {
  const old = new AbortController();
  let resolve!: (value: string) => void;
  vi.mocked(chatApi.attachment)
    .mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    )
    .mockResolvedValue(sample);
  const first = loadAttachment('m', 'late', old.signal);
  old.abort();
  const second = await loadAttachment('m', 'late', signal());
  resolve('data:image/gif;base64,QQ==');
  expect(await first).toBeUndefined();
  if (second?.status !== 'ok') throw new Error('missing');
  second.release();
  expect(create).toHaveBeenCalledTimes(1);
  expect(revoke).toHaveBeenCalledTimes(1);
});

it('同じローカル画像は取得をまとめ、作者・起点・パスを区別する', async () => {
  vi.mocked(chatApi.localImage).mockResolvedValue(local);
  const load = (id: string | null, path: string) => loadLocalImage(path, id, signal());
  const all = await Promise.all([
    load('a', 'work/x.png'),
    load('a', 'work/x.png'),
    load('b', 'work/x.png'),
    load('a', '~/x.png'),
    load('a', '/x.png'),
    load(null, '/x.png'),
    load('a', 'work/y.png'),
  ]);
  expect(chatApi.localImage).toHaveBeenCalledTimes(6);
  const urls = all.map((entry) => {
    if (entry?.status !== 'ok') throw new Error('missing');
    entry.release();
    return entry.src;
  });
  expect(urls[0]).toBe(urls[1]);
  expect(new Set(urls).size).toBe(6);
  expect(revoke).toHaveBeenCalledTimes(6);
});

it('最も古い未使用分からファイルのバイト数で追い出し、最近再訪した画像を残す', () => {
  const cache = new ImageCache(8);
  const three = { blob: new Blob(['123']) };
  const four = { blob: new Blob(['1234']) };
  cache.prime('a', three);
  cache.prime('b', four);
  cache.acquire('a', three).release();
  cache.prime('c', four);
  expect(cache.peek('b')).toBeUndefined();
  expect(cache.peek('a')).toBe(three);
  expect(cache.peek('c')).toBe(four);
  expect(cache.residentBytes).toBe(7);
});

it('同一パス差替中の旧版と新版を数え、最後の解放で上限に戻す', () => {
  const cache = new ImageCache(5);
  const old = cache.acquire('local', { blob: new Blob(['1234']) });
  const second = cache.acquire('local', { blob: new Blob(['5678']) });
  cache.prime('other', { blob: new Blob(['1']) });
  expect(cache.residentBytes).toBe(8);
  expect(cache.peek('other')).toBeUndefined();
  expect(revoke).not.toHaveBeenCalled();
  old.release();
  expect(revoke).toHaveBeenCalledExactlyOnceWith(old.src);
  expect(cache.residentBytes).toBe(4);
  second.release();
  expect(revoke).toHaveBeenLastCalledWith(second.src);
  const large = cache.acquire('big', { blob: new Blob(['1234567']) });
  expect(cache.residentBytes).toBe(7);
  large.release();
  expect(cache.residentBytes).toBe(0);
});

it('失敗した取得は共有を解き、再試行では1件の中止がもう1件を妨げない', async () => {
  vi.mocked(chatApi.attachment).mockRejectedValueOnce(new Error('retry')).mockResolvedValue(sample);
  const show = (s = signal()) => loadAttachment('m', 'retry', s);
  await expect(show()).rejects.toThrow('retry');
  const one = new AbortController();
  const [aborted, live] = [show(one.signal), show()];
  one.abort();
  expect(await aborted).toBeUndefined();
  const image = await live;
  if (image?.status !== 'ok') throw new Error('missing');
  image.release();
  expect(chatApi.attachment).toHaveBeenCalledTimes(2);
  expect(revoke).toHaveBeenCalledExactlyOnceWith(image.src);
});
