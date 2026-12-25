// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import { backendInfo } from '@/shared/lib/backends.test-support';
import type { QuotaReading } from '@/shared/types/domain';
import { useQuotaStore } from '../quotaStore';
import { useRuntimeStore } from '../store';
import { QuotaLine } from './QuotaLine';
import { QuotaList } from './QuotaList';

vi.mock('../api', () => ({ runtimeApi: { refreshQuotas: vi.fn(), snapshot: vi.fn() } }));

const codex: QuotaReading = {
  backend: 'codex',
  account: 'codex:desktop',
  state: 'ok',
  detail: '',
  plan: 'plus',
  windows: [
    { period: 'five_hour', label: '', remainingPercent: 75, resetsAt: null, limited: false },
    { period: 'weekly', label: '', remainingPercent: 18, resetsAt: null, limited: false },
  ],
  tokens: { scope: 'today', inputTokens: null, outputTokens: null, totalTokens: 120_000 },
  observedAt: Date.now(),
};
const claude: QuotaReading = {
  ...codex,
  backend: 'claude',
  account: 'claude:desktop',
  state: 'unknown',
  plan: null,
  windows: [],
  tokens: null,
};
const ollama: QuotaReading = {
  ...claude,
  backend: 'ollama',
  account: 'ollama:local',
  state: 'local',
  tokens: { scope: 'since_start', inputTokens: 2000, outputTokens: 300, totalTokens: 2300 },
};

beforeEach(() => {
  applyLanguage('ja');
  useRuntimeStore.setState({
    backends: [
      backendInfo({ id: 'codex', label: 'Codex' }),
      backendInfo({ id: 'claude', label: 'Claude' }),
      backendInfo({ id: 'ollama', label: 'Ollama' }),
    ],
  });
  useQuotaStore.setState({ quotas: [codex, claude, ollama], refreshing: false, refreshedAt: null });
});
afterEach(cleanup);

it('下端の一行は、いちばん残りの少ない枠を残り%で出し、20%以下を目立たせる', () => {
  const open = vi.fn();
  render(<QuotaLine backendIds={['codex', 'claude']} onOpen={open} />);
  const line = screen.getByRole('button');
  expect(line.textContent).toContain('Codex 週 残り18%');
  expect(line.textContent).toContain('残りわずか');
  fireEvent.click(line);
  expect(open).toHaveBeenCalled();
});

it('値がまだないときは「残量 不明」、ローカルだけのチャンネルでは出さない', () => {
  const { unmount } = render(<QuotaLine backendIds={['claude']} onOpen={() => {}} />);
  expect(screen.getByRole('button').textContent).toBe('残量 不明');
  unmount();
  render(<QuotaLine backendIds={['ollama']} onOpen={() => {}} />);
  expect(screen.queryByRole('button')).toBeNull();
});

it('一覧はログインごとに1行で、共有するエージェントの人数を添える', () => {
  render(<QuotaList agentBackends={['codex', 'codex', 'claude']} />);
  expect(screen.getAllByText('Codex')).toHaveLength(1);
  expect(screen.getByText('2人のエージェントが共有')).toBeTruthy();
  expect(screen.getByText('5時間 残り75%')).toBeTruthy();
  expect(screen.getByText('不明（会話で知らせが届くと表示します）')).toBeTruthy();
  expect(screen.getByText('残量なし（ローカル）')).toBeTruthy();
  expect(screen.getByText('起動から 入力 2000・出力 300 トークン')).toBeTruthy();
  expect(screen.getByText('今日 12万 トークン')).toBeTruthy();
});
