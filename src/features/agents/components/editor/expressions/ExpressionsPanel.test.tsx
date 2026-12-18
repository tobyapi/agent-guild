// @vitest-environment jsdom
// 表情タブ: 1つずつ選ぶ・外す（その場で保存）、画像を描ける AI がいるときだけまとめて生成できる
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import type { AgentExpressions, BackendInfo } from '@/shared/types/domain';
import { agentsApi } from '../../../api';
import { useExpressionsStore } from '../../../expressionsStore';
import { agentFixture, BACKENDS } from '../../../model/fixtures.test-support';
import { ExpressionsPanel } from './ExpressionsPanel';

let catalog: BackendInfo[] = BACKENDS;
vi.mock('@/features/runtime', async (original) => ({
  ...(await original<typeof import('@/features/runtime')>()),
  useBackends: () => catalog,
}));
// 切り抜きは画像の読み込みが要るので、確定するだけの部品に置き換える
vi.mock('@/shared/ui', async (original) => ({
  ...(await original<typeof import('@/shared/ui')>()),
  AvatarCropDialog: ({ onConfirm }: { onConfirm: (avatar: string) => void }) => (
    <button type="button" onClick={() => onConfirm('data:image/png;base64,CROPPED')}>
      切り抜きを確定
    </button>
  ),
}));

const agent = agentFixture({ id: 'a1', name: 'ルナ' });
const JOY = 'data:image/png;base64,JOY';
const painter: BackendInfo = { ...BACKENDS[1]!, frameGeneration: true };

function renderPanel(saved: AgentExpressions = { joy: JOY }) {
  vi.spyOn(agentsApi, 'expressions').mockResolvedValue(saved);
  useExpressionsStore.setState({ byAgent: { a1: saved } });
  return render(<ExpressionsPanel agent={agent} />);
}

/** 操作したあと、届いた答えを画面に反映し終えるまで待つ */
const settle = (work: () => unknown) =>
  act(() => {
    work();
    return Promise.resolve();
  });

const tile = (name: string) => screen.getByRole('group', { name });
const generateButton = () => screen.getByRole<HTMLButtonElement>('button', { name: '表情をまとめて生成' });

beforeEach(() => {
  applyLanguage('ja');
  catalog = BACKENDS;
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useExpressionsStore.setState({ byAgent: {} });
});

describe('ExpressionsPanel', () => {
  it('通常の顔と5つの表情を並べ、画像のない表情は未設定と出す', () => {
    renderPanel();
    expect(screen.getAllByRole('group')).toHaveLength(6);
    expect(within(tile('通常')).getByText(/いまのアバターです/)).toBeTruthy();
    expect(within(tile('思案')).getByText('未設定')).toBeTruthy();
    expect(within(tile('喜び')).queryByText('未設定')).toBeNull();
    expect(tile('喜び').querySelector('img')?.getAttribute('src')).toBe(JOY);
  });

  it('画像を選ぶと切り抜いてから、その表情だけを保存する', async () => {
    const setExpression = vi
      .spyOn(agentsApi, 'setExpression')
      .mockResolvedValue({ joy: JOY, thinking: 'data:image/png;base64,CROPPED' });
    renderPanel();
    const input = tile('思案').querySelector<HTMLInputElement>('input[type="file"]');
    const png = new File(['png'], 'face.png', { type: 'image/png' });
    fireEvent.change(input!, { target: { files: [png] } });
    await settle(() => fireEvent.click(screen.getByRole('button', { name: '切り抜きを確定' })));
    expect(setExpression).toHaveBeenCalledWith('a1', 'thinking', 'data:image/png;base64,CROPPED');
    await waitFor(() => expect(tile('思案').querySelector('img')).not.toBeNull());
  });

  it('外すと、その表情の画像を消す', async () => {
    const setExpression = vi.spyOn(agentsApi, 'setExpression').mockResolvedValue({});
    renderPanel();
    await settle(() => fireEvent.click(within(tile('喜び')).getByRole('button', { name: '外す' })));
    expect(setExpression).toHaveBeenCalledWith('a1', 'joy', null);
    await waitFor(() => expect(within(tile('喜び')).getByText('未設定')).toBeTruthy());
  });

  it('画像を描ける AI がなければ、まとめて生成できない理由を出す', () => {
    renderPanel();
    expect(generateButton().disabled).toBe(true);
    expect(screen.getByText(/画像を描ける AI が見つからないため/)).toBeTruthy();
    cleanup();

    catalog = [{ ...BACKENDS[0]!, frameGeneration: true }];
    renderPanel();
    expect(generateButton().disabled).toBe(true);
    expect(screen.getByText('Claude が使える状態になると、表情をまとめて生成できます。')).toBeTruthy();
  });

  it('使える AI に描いてもらい、失敗しても今の画像を残して理由を出す', async () => {
    catalog = [painter];
    let fail: (reason: unknown) => void = () => undefined;
    const generate = vi.spyOn(agentsApi, 'generateExpressions').mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    renderPanel();
    expect(screen.getByText(/Codex に、いまのアバターを見本にして/)).toBeTruthy();
    expect(screen.getByText('設定済みの画像も、生成した画像に置き換わります。')).toBeTruthy();
    fireEvent.click(generateButton());
    expect(generate).toHaveBeenCalledWith('a1', 'codex');
    expect(screen.getByRole('status').textContent).toContain('最長で10分');

    await settle(() => fail({ code: 'runtime', message: '描けませんでした' }));
    expect(screen.getByRole('alert').textContent).toBe('描けませんでした');
    expect(tile('喜び').querySelector('img')?.getAttribute('src')).toBe(JOY);
  });

  it('中止すると、生成を取り消して画像はそのままと知らせる', async () => {
    catalog = [painter];
    let fail: (reason: unknown) => void = () => undefined;
    vi.spyOn(agentsApi, 'generateExpressions').mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    const cancel = vi.spyOn(agentsApi, 'cancelExpressionGeneration').mockResolvedValue(null);
    renderPanel();
    fireEvent.click(generateButton());
    await settle(() => fireEvent.click(screen.getByRole('button', { name: '中止' })));
    expect(cancel).toHaveBeenCalled();
    await settle(() => fail({ code: 'runtime', message: '取り消しました' }));
    expect(screen.getByRole('status').textContent).toBe('生成を中止しました。画像はそのままです。');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
