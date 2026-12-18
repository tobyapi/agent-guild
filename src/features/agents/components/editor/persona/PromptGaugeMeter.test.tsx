// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import type { PromptGauge } from '@/shared/types/domain';
import { agentsApi } from '../../../api';
import { newDraft } from '../../../model/draft';
import { GAUGE_DELAY_MS } from '../../../model/promptGauge';
import { PromptGaugeMeter } from './PromptGaugeMeter';

/** 返事を好きな順に返せる計測 */
function pending() {
  let resolve: (gauge: PromptGauge) => void = () => undefined;
  const promise = new Promise<PromptGauge>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** 計測の返事を返し、画面に反映されるまで待つ */
const answer = (call: ReturnType<typeof pending>, gauge: PromptGauge) =>
  act(() => {
    call.resolve(gauge);
    return call.promise.then(() => undefined);
  });

const draft = newDraft(undefined, [], 0);
const meter = () => screen.getByRole('meter', { name: 'プロンプトの容量' });
const waitForMeasure = () => act(() => vi.advanceTimersByTimeAsync(GAUGE_DELAY_MS));

beforeEach(() => {
  applyLanguage('ja');
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('プロンプトの容量ゲージ', () => {
  it('入力が止まってから量り、使っている量と人格と文体の分を出す', async () => {
    const measure = vi
      .spyOn(agentsApi, 'measurePrompt')
      .mockResolvedValue({ used: 12_000, persona: 3_000, limit: 24_000 });
    const view = render(<PromptGaugeMeter draft={draft} agentId="a1" />);
    expect(meter().getAttribute('aria-valuetext')).toBe('計測しています…');
    // 打っているあいだは量らない
    view.rerender(<PromptGaugeMeter draft={{ ...draft, name: 'ル' }} agentId="a1" />);
    view.rerender(<PromptGaugeMeter draft={{ ...draft, name: 'ルナ' }} agentId="a1" />);
    expect(measure).not.toHaveBeenCalled();
    await waitForMeasure();
    expect(measure).toHaveBeenCalledTimes(1);
    expect(measure).toHaveBeenCalledWith(expect.objectContaining({ name: 'ルナ' }), 'a1');
    expect(screen.getByText('12,000 / 24,000 文字')).toBeTruthy();
    expect(meter().getAttribute('aria-valuenow')).toBe('12000');
    expect(meter().getAttribute('aria-valuemax')).toBe('24000');
    expect(meter().getAttribute('aria-valuetext')).toBe(
      '上限 24,000 文字のうち 12,000 文字を使っています。人格と文体は 3,000 文字です。',
    );
    expect(screen.getByText('人格と文体 3,000')).toBeTruthy();
    expect(screen.getByText('役割と共通の指示 9,000')).toBeTruthy();
    expect(screen.queryByText(/上限/, { selector: 'p span' })).toBeNull();
  });

  it('古い入力への返事は捨て、プロンプトに出ない見た目の変更では量り直さない', async () => {
    const first = pending();
    const second = pending();
    const measure = vi
      .spyOn(agentsApi, 'measurePrompt')
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    const view = render(<PromptGaugeMeter draft={draft} agentId={null} />);
    await waitForMeasure();
    const written = { ...draft, persona: { ...draft.persona, instructions: '結論から書く' } };
    view.rerender(<PromptGaugeMeter draft={written} agentId={null} />);
    await waitForMeasure();
    expect(measure).toHaveBeenCalledTimes(2);
    await answer(second, { used: 20_000, persona: 700, limit: 24_000 });
    await answer(first, { used: 9_000, persona: 600, limit: 24_000 });
    expect(screen.getByText('20,000 / 24,000 文字')).toBeTruthy();
    expect(screen.getByText('上限が近づいています。')).toBeTruthy();

    view.rerender(<PromptGaugeMeter draft={{ ...written, avatar: '🦊', color: '#123456' }} agentId={null} />);
    await act(() => vi.advanceTimersByTimeAsync(GAUGE_DELAY_MS * 3));
    expect(measure).toHaveBeenCalledTimes(2);
    expect(meter().closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('false');
  });

  it('上限を超えたら知らせ、量れなければ通知を出さずに注記だけにする', async () => {
    const measure = vi
      .spyOn(agentsApi, 'measurePrompt')
      .mockResolvedValueOnce({ used: 30_000, persona: 9_000, limit: 24_000 })
      .mockRejectedValueOnce(new Error('runner is not ready'));
    const view = render(<PromptGaugeMeter draft={draft} agentId={null} />);
    await waitForMeasure();
    expect(screen.getByText(/上限を超えています。/)).toBeTruthy();
    expect(meter().getAttribute('aria-valuenow')).toBe('24000');

    view.rerender(<PromptGaugeMeter draft={{ ...draft, role: '調べもの' }} agentId={null} />);
    await waitForMeasure();
    expect(measure).toHaveBeenCalledTimes(2);
    // 古い量は出さず、量れなかったことだけを添える（通知は出さない）
    expect(meter().getAttribute('aria-valuetext')).toBe('いまは計測できません');
    expect(screen.queryByText('30,000 / 24,000 文字')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
