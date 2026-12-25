// @vitest-environment jsdom
// 右のメンバーパネルを消したあとの「Google で自分だけ検索」の入口（エージェント編集画面の足元）。
// Gemini のエージェントで、macOS のデスクトップ窓のときだけ出し、開いているチャンネルの文脈で開く。切り替えたら閉じる。
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import type { Agent, Channel } from '@/shared/types/domain';
import { channelsApi } from '../api';
import { useChannelsStore } from '../store';
import { PrivateSearchAction } from './PrivateSearchAction';

const backends: Record<string, { id: string; status: string }> = {
  gemini: { id: 'gemini', status: 'ready' },
  claude: { id: 'claude', status: 'ready' },
};
vi.mock('@/features/runtime', () => ({ useBackend: (id: string) => backends[id] }));
vi.mock('../api', () => ({ channelsApi: { privateSearchPanel: vi.fn().mockResolvedValue(null) } }));

const agent = (id: string, backend: string) => ({ id, name: id, backend }) as unknown as Agent;
const channel = (id: string) => ({ id, name: id }) as unknown as Channel;
const LABEL = 'Google で自分だけ検索';
const realAgent = navigator.userAgent;

function asMacDesktop(on: boolean) {
  Object.defineProperty(navigator, 'userAgent', {
    configurable: true,
    value: on ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0)' : realAgent,
  });
  if (on) Object.assign(window, { __TAURI_INTERNALS__: {} });
  else Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
}

beforeEach(() => {
  applyLanguage('ja');
  useChannelsStore.setState({ channels: [channel('c1'), channel('c2')], activeId: 'c1' });
});
afterEach(() => {
  cleanup();
  asMacDesktop(false);
  vi.mocked(channelsApi.privateSearchPanel).mockClear();
});

it('macOS のデスクトップ窓で Gemini のエージェントなら、開いているチャンネルで開き、切り替えたら閉じる', () => {
  asMacDesktop(true);
  render(<PrivateSearchAction agent={agent('g', 'gemini')} />);
  fireEvent.click(screen.getByRole('button', { name: LABEL }));
  expect(channelsApi.privateSearchPanel).toHaveBeenLastCalledWith('g', 'c1', true);
  act(() => useChannelsStore.setState({ activeId: 'c2' }));
  expect(channelsApi.privateSearchPanel).toHaveBeenLastCalledWith('g', 'c1', false);
});

it('Gemini でないエージェントには出さない', () => {
  asMacDesktop(true);
  render(<PrivateSearchAction agent={agent('c', 'claude')} />);
  expect(screen.queryByRole('button', { name: LABEL })).toBeNull();
});

it('macOS のデスクトップ窓でなければ出さない（ほかではバックエンドが使えない）', () => {
  render(<PrivateSearchAction agent={agent('g', 'gemini')} />);
  expect(screen.queryByRole('button', { name: LABEL })).toBeNull();
});
