// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { primeAttachment } from '../attachmentStore';
import { chatApi, type LocalImage } from '../api';
import { message } from '../model/choiceFixtures.test-support';
import { MessageAttachments } from './MessageAttachments';
import { LocalImageView } from './LocalImageView';
import { MessageBody } from './MessageBody';
import {
  create,
  expectImagesReleased,
  nearby,
  observed,
  revoke,
  stubImageEnvironment,
} from './MessageImages.test-support';

vi.mock('../api', () => ({ chatApi: { attachment: vi.fn(), localImage: vi.fn() } }));

// 2バイトまで残す。実ファイルを大量に確保せず、拡大中に別画像を押し出す。
vi.mock('../model/imageCache', async (importOriginal) => {
  const { ImageCache } = await importOriginal<typeof import('../model/imageCache')>();
  return {
    ImageCache: class extends ImageCache {
      constructor() {
        super(2);
      }
    },
  };
});

const file = { path: 'work/same.png', alt: '絵' };
const ok = { status: 'ok', mime: 'image/png', base64: 'YQ==' } as const;

function attachment(id: string) {
  const image = { id, name: id + '.png', mediaType: 'image/png', size: 1 };
  return <MessageAttachments message={message({ id: 'm', attachments: [image] })} />;
}

beforeEach(() => {
  stubImageEnvironment();
  Object.assign(HTMLDialogElement.prototype, { showModal: vi.fn() });
  vi.mocked(chatApi.attachment).mockResolvedValue('data:image/png;base64,YQ==');
  vi.mocked(chatApi.localImage).mockResolvedValue(ok);
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  expectImagesReleased();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it('一覧から離れている間は取得せず、拡大中は画面外でも同じ URL を保つ', async () => {
  const view = render(
    <>
      {attachment('first')}
      <LocalImageView image={file} agentId="a" />
    </>,
  );
  expect(observed.size).toBe(2);
  await nearby(false);
  expect(chatApi.attachment).not.toHaveBeenCalled();
  expect(chatApi.localImage).not.toHaveBeenCalled();
  await nearby(true);
  await screen.findByAltText('絵');
  const image = screen.getByAltText('first.png');
  const src = image.getAttribute('src');
  fireEvent.click(image);
  await nearby(false);
  expect(view.container.querySelector('dialog img')?.getAttribute('src')).toBe(src);
  expect(revoke).toHaveBeenCalledTimes(1);
  primeAttachment('pressure', 'data:image/png;base64,YWI=');
  expect(revoke).not.toHaveBeenCalledWith(src);
  expect(view.container.querySelector('dialog img')?.getAttribute('src')).toBe(src);
  fireEvent(view.container.querySelector('dialog')!, new Event('cancel'));
  // フォーカスが戻らず、再観測でも画面外だった場合は解放する。
  await nearby(false);
  expect(revoke).toHaveBeenCalledWith(src);
  await nearby(true);
  expect(screen.getByAltText('first.png').getAttribute('src')).not.toBe(src);
  expect(chatApi.attachment).toHaveBeenCalledTimes(1);
  expect(chatApi.localImage).toHaveBeenCalledTimes(2);
});

it.each(['添付', 'ローカル'])('拡大中に元の行が画面外へ出ても、Esc で元の画像ボタンに戻る（%s）', async (kind) => {
  const view = render(kind === '添付' ? attachment('esc') : <LocalImageView image={file} agentId="a" />);
  await nearby(true);
  const image = await screen.findByAltText(kind === '添付' ? 'esc.png' : '絵');
  const thumb = image.closest('button')!;
  const queued = [...observed.values()][0]!;
  thumb.focus();
  fireEvent.click(thumb);
  const dialog = view.container.querySelector('dialog')!;
  // jsdom では showModal と Esc による cancel を補う。
  dialog.querySelector('button')!.focus();
  act(() => queued(false));
  await nearby(false);
  expect(dialog.contains(document.activeElement)).toBe(true);
  fireEvent(dialog, new Event('cancel', { cancelable: true }));
  expect(dialog.isConnected).toBe(false);
  expect(document.activeElement).toBe(thumb);
  await nearby(true);
  expect(document.activeElement).toBe(thumb);
  expect(revoke).not.toHaveBeenCalled();
  thumb.blur();
  await nearby(false);
  expect(revoke).toHaveBeenCalledTimes(1);
});

it.each(['添付', 'ローカル'])('画面外に出た画像はフォーカスが移るまで元のボタンと URL を保つ（%s）', async (kind) => {
  render(
    <>
      {kind === '添付' ? attachment('scroll') : <LocalImageView image={file} agentId="a" />}
      <button type="button">次へ</button>
    </>,
  );
  await nearby(true);
  const image = await screen.findByAltText(kind === '添付' ? 'scroll.png' : '絵');
  const thumb = image.closest('button')!;
  const src = image.getAttribute('src');
  act(() => thumb.focus());
  await nearby(false);
  expect(document.activeElement).toBe(thumb);
  expect(thumb.disabled).toBe(false);
  expect(thumb.querySelector('img')?.getAttribute('src')).toBe(src);
  expect(revoke).not.toHaveBeenCalled();

  const next = screen.getByRole('button', { name: '次へ' });
  act(() => next.focus());
  expect(document.activeElement).toBe(next);
  expect(revoke).toHaveBeenCalledWith(src);
});

it('ローカル画像内の移動と、画面内へ戻ってからのフォーカス移動では画像を手放さない', async () => {
  render(<LocalImageView image={file} agentId="a" />);
  await nearby(true);
  const thumb = (await screen.findByAltText('絵')).closest('button')!;
  act(() => screen.getByText(file.path).closest('button')!.focus());
  await nearby(false);
  act(() => thumb.focus());
  expect(document.activeElement).toBe(thumb);
  await nearby(true);
  act(() => thumb.blur());
  expect(revoke).not.toHaveBeenCalled();
  await nearby(false);
  expect(revoke).toHaveBeenCalledTimes(1);
});

it('失敗時は明示的に再試行できる', async () => {
  vi.mocked(chatApi.attachment).mockRejectedValueOnce(new Error('retry'));
  vi.mocked(chatApi.localImage).mockResolvedValueOnce({ status: 'notFound' });
  render(
    <>
      {attachment('retry')}
      <LocalImageView image={file} agentId="a" />
    </>,
  );
  await nearby(true);
  const retry = screen.getAllByRole('button', { name: /再読み込み/ });
  expect(retry).toHaveLength(2);
  for (const button of retry) fireEvent.click(button);
  await screen.findByAltText('retry.png');
  expect(await screen.findByAltText('絵')).toBeTruthy();
  expect(chatApi.attachment).toHaveBeenCalledTimes(2);
  expect(chatApi.localImage).toHaveBeenCalledTimes(2);
});

it('再訪・同じパスを含む本文の更新では同サイズでも読み直す', async () => {
  const body = (caption: string) => (
    <MessageBody content={caption + ' ![絵](work/same.png)'} agentId="a" render={() => ''} />
  );
  const view = render(body('前'));
  await nearby(true);
  const old = (await screen.findByAltText('絵')).getAttribute('src');
  vi.mocked(chatApi.localImage).mockResolvedValue({ ...ok, base64: 'Yg==' });
  view.rerender(body('後'));
  expect(screen.queryByAltText('絵')).toBeNull();
  expect(revoke).toHaveBeenCalledWith(old);
  expect((await screen.findByAltText('絵')).getAttribute('src')).not.toBe(old);
  expect(create.mock.calls[1]![0]).not.toBe(create.mock.calls[0]![0]);
  await nearby(false);
  vi.mocked(chatApi.localImage).mockResolvedValue({ status: 'notFound' });
  await nearby(true);
  expect(screen.getByText('見つかりません')).toBeTruthy();
  expect(screen.queryByAltText('絵')).toBeNull();
  expect(chatApi.localImage).toHaveBeenCalledTimes(3);
});

it('表示中に作者が変われば、旧起点から遅れて届く結果を破棄する', async () => {
  let reply!: (value: LocalImage) => void;
  vi.mocked(chatApi.localImage).mockReturnValueOnce(
    new Promise((resolve) => {
      reply = resolve;
    }),
  );
  const view = render(<LocalImageView image={file} agentId="a" />);
  await nearby(true);
  view.rerender(<LocalImageView image={file} agentId="b" />);
  const src = (await screen.findByAltText('絵')).getAttribute('src');
  await act(async () => {
    reply({ status: 'notFound' });
    await Promise.resolve();
  });
  expect(screen.getByAltText('絵').getAttribute('src')).toBe(src);
  expect(chatApi.localImage).toHaveBeenLastCalledWith(file.path, 'b');
  expect(create).toHaveBeenCalledTimes(1);
});
