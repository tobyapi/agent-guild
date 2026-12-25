// @vitest-environment jsdom
// 編集画面の足元: 保存済みのエージェントだけ、記憶の手帳を開ける
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openMemoryLedger } from '@/features/memory';
import { applyLanguage } from '@/shared/i18n';
import { agentFixture } from '../../model/fixtures.test-support';
import { EditorFooter } from './EditorFooter';

vi.mock('@/features/memory', () => ({ openMemoryLedger: vi.fn() }));

beforeEach(() => applyLanguage('ja'));
afterEach(() => {
  cleanup();
  vi.mocked(openMemoryLedger).mockClear();
});

it('記憶の手帳を、そのエージェントの名前で開く', () => {
  render(<EditorFooter agent={agentFixture({ id: 'a1', name: 'ルナ' })} formId="form" saving={false} />);
  fireEvent.click(screen.getByRole('button', { name: '記憶の手帳' }));
  expect(openMemoryLedger).toHaveBeenCalledWith({ agentId: 'a1', name: 'ルナ' });
});

it('作成中は出さない', () => {
  render(<EditorFooter agent={null} formId="form" saving={false} />);
  expect(screen.queryByRole('button', { name: '記憶の手帳' })).toBeNull();
});

it('足された補助操作（例: Gemini の自分だけ検索）は保存済みのエージェントにだけ、そのエージェントで出す', () => {
  const extra = vi.fn((agent: { name: string }) => <button type="button">{`${agent.name} の追加操作`}</button>);
  render(
    <EditorFooter agent={agentFixture({ id: 'a1', name: 'ルナ' })} formId="form" saving={false} extraActions={extra} />,
  );
  expect(screen.getByRole('button', { name: 'ルナ の追加操作' })).toBeTruthy();
  cleanup();
  extra.mockClear();
  render(<EditorFooter agent={null} formId="form" saving={false} extraActions={extra} />);
  expect(extra).not.toHaveBeenCalled();
});
