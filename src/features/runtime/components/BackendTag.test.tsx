// @vitest-environment jsdom
// 札の状態の出し方: ふだんは言葉、狭いサイドバーの行では印だけ（言葉はツールチップと読み上げに残す）
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { BackendInfo, BackendStatus } from '@/shared/types/domain';
import { backendStatusWord } from '../model/status';
import { BackendTag } from './BackendTag';

let backend: BackendInfo;
vi.mock('../hooks/useRuntime', () => ({ useBackend: () => backend }));

afterEach(cleanup);

const withStatus = (status: BackendStatus) => {
  backend = { id: 'codex', label: 'Codex CLI', status, statusMessage: '案内の文' } as unknown as BackendInfo;
};
/** 画面に見える文字（読み上げ専用の文字を除く） */
const visibleText = (tag: HTMLElement) => {
  const copy = tag.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('[class*="hidden"]').forEach((node) => node.remove());
  return copy.textContent;
};

it.each<BackendStatus>(['needs_auth', 'stopped', 'unavailable'])(
  'compact は %s を印だけで見せ、状態の全文をツールチップと読み上げに残す',
  (status) => {
    withStatus(status);
    const { container } = render(
      <button type="button">
        <BackendTag backendId="codex" compact />
      </button>,
    );
    const tag = container.querySelector<HTMLElement>('[data-tone]') as HTMLElement;
    const word = `codex · ${backendStatusWord(status)}`;
    expect(tag.querySelector('svg')).not.toBeNull();
    expect(visibleText(tag)).toBe('');
    expect(tag.textContent).toBe(word);
    expect(tag.title).toContain(word);
    expect(tag.title).toContain('案内の文');
  },
);

it('compact でも、準備ができていればふだんと同じ札', () => {
  withStatus('ready');
  const plain = render(<BackendTag backendId="codex" />).container.innerHTML;
  cleanup();
  expect(render(<BackendTag backendId="codex" compact />).container.innerHTML).toBe(plain);
});

it('compact でなければ状態の言葉を見せる', () => {
  withStatus('needs_auth');
  const { container } = render(<BackendTag backendId="codex" />);
  expect(visibleText(container)).toContain(backendStatusWord('needs_auth'));
});
