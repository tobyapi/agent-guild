// @vitest-environment jsdom
// 台本プレビューのブース: 場面を切り替えると見本の台詞が変わり、実声テストは選んだ AI の答えだけを見せる
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import type { BackendInfo } from '@/shared/types/domain';
import { agentsApi } from '../../../api';
import { newDraft, type AgentDraft } from '../../../model/draft';
import { BACKENDS, TEMPLATES } from '../../../model/fixtures.test-support';
import { AuditionBooth } from './AuditionBooth';

const catalog: BackendInfo[] = BACKENDS;
vi.mock('@/features/runtime', async (original) => ({
  ...(await original<typeof import('@/features/runtime')>()),
  useBackends: () => catalog,
  useBackend: (id: string) => catalog.find((backend) => backend.id === id),
}));

function draft(overrides: Partial<AgentDraft> = {}): AgentDraft {
  return { ...newDraft(TEMPLATES[0], BACKENDS, 0), name: 'ルナ', backend: 'codex', ...overrides };
}

/** 答えを返す時を、テストが決める */
function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

/** 操作したあと、届いた答えを画面に反映し終えるまで待つ */
const settle = (work: () => unknown) =>
  act(() => {
    work();
    return Promise.resolve();
  });

const testButton = () => screen.getByRole('button', { name: /実声テスト/ });

beforeEach(() => applyLanguage('ja'));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AuditionBooth', () => {
  it('場面を選ぶと、見出しと台詞が変わる（AI は使わない）', () => {
    const testVoice = vi.spyOn(agentsApi, 'testVoice');
    render(<AuditionBooth draft={draft()} />);
    expect(screen.getByText('初対面の挨拶')).toBeTruthy();
    expect(screen.getByText(/わたしはルナです/)).toBeTruthy();
    expect(screen.getByText('アプリが組み立てた見本です。AI は使っていません。')).toBeTruthy();

    fireEvent.click(screen.getByRole('radio', { name: 'ダメ出し' }));
    expect(screen.getByRole('radio', { name: 'ダメ出し' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('専門家としての率直なダメ出し')).toBeTruthy();
    expect(screen.getByText(/この案は前提が弱い/)).toBeTruthy();
    expect(screen.getByText(/個性を抑えて簡潔に/)).toBeTruthy();
    expect(testVoice).not.toHaveBeenCalled();
  });

  it('実声テストは、問い合わせ中を知らせ、届いた答えを吹き出しで見せる', async () => {
    const answer = deferred<string>();
    const testVoice = vi.spyOn(agentsApi, 'testVoice').mockReturnValue(answer.promise);
    render(<AuditionBooth draft={draft()} />);
    fireEvent.click(testButton());

    expect(testVoice).toHaveBeenCalledWith(expect.objectContaining({ name: 'ルナ', backend: 'codex' }), 'greeting');
    expect((testButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toContain('Codex に話してもらっています');

    await settle(() => answer.resolve('やあ、ルナだよ。'));
    const caption = screen.getByText('Codex の返答（保存はしません）');
    expect(within(caption.closest('figure')!).getByText('やあ、ルナだよ。')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('');
    expect((testButton() as HTMLButtonElement).disabled).toBe(false);
  });

  it('失敗したら、その場に理由を出す', async () => {
    vi.spyOn(agentsApi, 'testVoice').mockRejectedValue({ code: 'runtime', message: 'AI が応答しませんでした' });
    render(<AuditionBooth draft={draft()} />);
    await settle(() => fireEvent.click(testButton()));
    expect(screen.getByRole('alert').textContent).toBe('AI が応答しませんでした');
  });

  it('答えが届く前に場面や入力が変わったら、その答えは捨てる', async () => {
    const answer = deferred<string>();
    vi.spyOn(agentsApi, 'testVoice').mockReturnValue(answer.promise);
    const view = render(<AuditionBooth draft={draft()} />);
    fireEvent.click(testButton());
    view.rerender(<AuditionBooth draft={draft({ tone: '古風な言い回し' })} />);

    await settle(() => answer.resolve('古い人格の声'));
    expect(screen.queryByText('古い人格の声')).toBeNull();
    expect((testButton() as HTMLButtonElement).disabled).toBe(false);

    const second = deferred<string>();
    vi.spyOn(agentsApi, 'testVoice').mockReturnValue(second.promise);
    fireEvent.click(testButton());
    fireEvent.click(screen.getByRole('radio', { name: '報告' }));
    await settle(() => second.resolve('挨拶の場面の声'));
    expect(screen.queryByText('挨拶の場面の声')).toBeNull();
  });

  it('AI を選んでいない・使えない AI のときは、理由を添えて押せない', () => {
    const view = render(<AuditionBooth draft={draft({ backend: '' })} />);
    expect((testButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('「AI と権限」で AI を選ぶと、実際の声を試せます。')).toBeTruthy();

    view.rerender(<AuditionBooth draft={draft({ backend: 'claude' })} />);
    expect((testButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Claude はいま使えません/)).toBeTruthy();
  });
});
