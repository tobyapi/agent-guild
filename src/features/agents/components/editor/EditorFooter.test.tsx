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
