// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useToastStore } from '@/shared/ui/toast/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import localLink from '../../../../contracts/ipc/open-local-path.json';
import { chatApi } from '../api';
import { createMarkdownRenderer } from '../model/markdown';
import { renderDiagram } from '../model/mermaid';
import { sanitizeHtml } from '../model/sanitize';
import { MessageBody } from './MessageBody';

vi.mock('../api', () => ({
  chatApi: {
    openUrl: vi.fn(),
    openLocalPath: vi.fn(),
    localImage: vi.fn(),
    revealLocalFile: vi.fn(),
  },
}));
vi.mock('../model/mermaid', () => ({ renderDiagram: vi.fn() }));

const markdown = createMarkdownRenderer([]);
const renderBody = (content: string) => sanitizeHtml(markdown(content));
const writeText = vi.fn((text: string) => Promise.resolve(text));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(chatApi.openLocalPath).mockResolvedValue(localLink.result);
  vi.mocked(chatApi.openUrl).mockResolvedValue(null);
  vi.mocked(chatApi.localImage).mockResolvedValue({ status: 'unsupported' });
  vi.mocked(chatApi.revealLocalFile).mockResolvedValue(null);
  writeText.mockImplementation((text) => Promise.resolve(text));
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});
afterEach(cleanup);

describe('MessageBody', () => {
  it('ローカル文書を開き、Shift クリックでフォルダ表示を依頼する', () => {
    render(
      <MessageBody
        content={`${localLink.markdown} [*共有*](//server/x) [*相対*](../x) [Web](https://example.org)`}
        render={renderBody}
      />,
    );
    const label = screen.getByText('手順');
    expect(fireEvent.click(label)).toBe(false);
    expect(chatApi.openLocalPath).toHaveBeenCalledWith(localLink.args.path, localLink.args.reveal);
    fireEvent.click(label, { shiftKey: true });
    expect(chatApi.openLocalPath).toHaveBeenCalledWith(localLink.args.path, true);
    fireEvent.click(screen.getByText('共有'));
    fireEvent.click(screen.getByText('相対'));
    fireEvent.click(screen.getByRole('link', { name: 'Web' }));
    expect(chatApi.openLocalPath).toHaveBeenCalledTimes(2);
    expect(chatApi.openUrl).toHaveBeenCalledExactlyOnceWith('https://example.org');
  });

  it('見つからないファイルのエラーをトーストに出す', async () => {
    const message = 'ローカルファイルが見つかりません';
    vi.mocked(chatApi.openLocalPath).mockRejectedValue(new Error(message));
    render(<MessageBody content="[手順](/tmp/missing.md)" render={renderBody} />);
    fireEvent.click(screen.getByRole('link', { name: '手順' }));
    await waitFor(() => expect(useToastStore.getState().toasts.at(-1)).toMatchObject({ kind: 'error', message }));
  });

  it('コードブロックにコピーのボタンを差し込み、押すと中身をコピーする', async () => {
    const view = render(<MessageBody content={'```ts\nconst a = "<b>";\n```'} render={renderBody} />);
    expect(view.container.querySelector('.hljs-keyword')?.textContent).toBe('const');
    fireEvent.click(screen.getByRole('button', { name: 'コピー' }));
    expect(writeText).toHaveBeenCalledWith('const a = "<b>";');
    expect(await screen.findByText('コピーしました')).toBeTruthy();
  });

  it('閉じた mermaid は図にしてソースを畳み、コピーは残す', async () => {
    vi.mocked(renderDiagram).mockResolvedValue({ ok: true, svg: '<svg data-testid="diagram"></svg>' });
    const view = render(<MessageBody content={'```mermaid\ngraph TD\n  A-->B\n```'} render={renderBody} />);
    expect(await screen.findByTestId('diagram')).toBeTruthy();
    expect(renderDiagram).toHaveBeenCalledWith('graph TD\n  A-->B', 'dark');
    await waitFor(() => {
      expect(view.container.querySelector('[data-embed="mermaid"]')?.hasAttribute('data-rendered')).toBe(true);
    });
    expect(screen.getByRole('button', { name: 'コピー' })).toBeTruthy();
  });

  it('描けない図はソースを見せたままにし、書きかけの mermaid は描こうとしない', async () => {
    vi.mocked(renderDiagram).mockResolvedValue({ ok: false });
    const view = render(<MessageBody content={'```mermaid\nこれは図ではない\n```'} render={renderBody} />);
    expect(await screen.findByText(/図を描けませんでした/)).toBeTruthy();
    expect(view.container.querySelector('[data-rendered]')).toBeNull();
    expect(view.container.querySelector('pre')?.textContent).toContain('これは図ではない');

    vi.mocked(renderDiagram).mockClear();
    view.rerender(<MessageBody content={'```mermaid\ngraph TD\n  A-->'} render={renderBody} />);
    expect(view.container.querySelector('pre')?.textContent).toContain('A-->');
    expect(renderDiagram).not.toHaveBeenCalled();
  });

  it('外の画像は押すまで読み込まず、読み込んだ画像は押すと大きく見られる', () => {
    Object.assign(HTMLDialogElement.prototype, { showModal: vi.fn() });
    const view = render(<MessageBody content="![図](https://img.example.com/a.png)" render={renderBody} />);
    expect(view.container.querySelector('img')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /img\.example\.com から読み込む/ }));
    const image = view.container.querySelector('img');
    expect(image?.getAttribute('src')).toBe('https://img.example.com/a.png');
    expect(image?.getAttribute('referrerpolicy')).toBe('no-referrer');
    fireEvent.click(screen.getByRole('button', { name: '図 を大きく表示' }));
    expect(view.container.querySelector('dialog img')?.getAttribute('src')).toBe('https://img.example.com/a.png');
  });

  it('外の動画も押してから読み込み、data: の画像はそのまま見せる', () => {
    const content = '![録画](https://v.example.com/a.mp4)\n\n![紋](data:image/png;base64,iVBORw0KGgo=)';
    const view = render(<MessageBody content={content} render={renderBody} />);
    expect(view.container.querySelector('video')).toBeNull();
    expect(view.container.querySelector('img')?.getAttribute('alt')).toBe('紋');
    fireEvent.click(screen.getByRole('button', { name: /v\.example\.com から読み込む/ }));
    expect(view.container.querySelector('video')?.getAttribute('src')).toBe('https://v.example.com/a.mp4');
  });

  it('ローカル画像を読み込み、パスからファイラを開き、画像を大きく表示する', async () => {
    Object.assign(HTMLDialogElement.prototype, { showModal: vi.fn() });
    vi.mocked(chatApi.localImage).mockResolvedValue({ status: 'ok', mime: 'image/png', base64: 'aW1hZ2U=' });
    const view = render(<MessageBody content="![完成図](work/output.png)" render={renderBody} agentId="agent-1" />);

    const image = await screen.findByAltText('完成図');
    expect(image.getAttribute('src')).toBe('data:image/png;base64,aW1hZ2U=');
    expect(chatApi.localImage).toHaveBeenCalledWith('work/output.png', 'agent-1');
    fireEvent.click(screen.getByRole('button', { name: /work\/output\.png/ }));
    expect(chatApi.revealLocalFile).toHaveBeenCalledWith('work/output.png', 'agent-1');
    fireEvent.click(screen.getByRole('button', { name: '完成図 を大きく表示' }));
    expect(view.container.querySelector('dialog img')?.getAttribute('src')).toBe('data:image/png;base64,aW1hZ2U=');
  });

  it('ローカル画像が無い・表示非対応の状態を示す', async () => {
    vi.mocked(chatApi.localImage).mockImplementation((path) =>
      Promise.resolve(path.includes('missing') ? { status: 'notFound' } : { status: 'unsupported' }),
    );
    render(<MessageBody content={'/tmp/missing.png\n/tmp/not-image.webp'} render={renderBody} agentId="agent-1" />);
    expect(await screen.findByText('見つかりません')).toBeTruthy();
    expect(await screen.findByText('表示できません')).toBeTruthy();
  });

  it('生の HTML は要素にせず、差し込み口の属性を本文から作らせない', () => {
    const content =
      '<span data-embed="image" data-src="https://evil.example/x.png"></span><img src=x onerror=alert(1)>';
    const view = render(<MessageBody content={content} render={renderBody} />);
    expect(view.container.querySelector('[data-embed], img')).toBeNull();
    expect(view.container.textContent).toContain('data-embed');
  });
});
