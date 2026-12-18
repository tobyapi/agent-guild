// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { currentExpressiveness, loadExpressiveness } from '@/features/runtime';
import { applyLanguage } from '@/shared/i18n';
import { ToastViewport } from '@/shared/ui';
import { ExpressivenessSection } from './ExpressivenessSection';

// runtime のストアと保存の流れは本物を使い、バックエンドの呼び出しだけを差し替える
const backend = vi.hoisted(() => ({ invoke: vi.fn<(command: string, args?: unknown) => Promise<unknown>>() }));
vi.mock('@/shared/api', () => ({ invoke: backend.invoke, listen: vi.fn() }));

const radio = (name: RegExp) => screen.getByRole<HTMLInputElement>('radio', { name });

beforeEach(async () => {
  backend.invoke.mockResolvedValue('standard');
  await loadExpressiveness();
  backend.invoke.mockReset();
});

afterEach(() => {
  cleanup();
  applyLanguage('ja');
});

it('静寂・標準・豊かの3つを説明つきで並べ、いまの値を選んだ状態で見せる', () => {
  render(<ExpressivenessSection />);
  expect(screen.getByRole('group', { name: '装飾・動き・音の使い方' })).toBeTruthy();
  expect(screen.getAllByRole('radio')).toHaveLength(3);
  expect(radio(/^静寂/).checked).toBe(false);
  expect(radio(/^標準/).checked).toBe(true);
  expect(radio(/^豊か/).checked).toBe(false);
  expect(screen.getByText('装飾・動き・固有の音を使いません。')).toBeTruthy();
  expect(screen.getByText('気持ちが動く場面で、装飾と動きを積極的に使います。')).toBeTruthy();
  expect(screen.getByText(/エージェントの書き方には次の返答から反映します/)).toBeTruthy();
});

it('選ぶとすぐ保存し、選んだ値に切り替わる', async () => {
  backend.invoke.mockResolvedValue(null);
  render(<ExpressivenessSection />);
  fireEvent.click(radio(/^豊か/));
  expect(backend.invoke).toHaveBeenCalledExactlyOnceWith('set_expressiveness', { level: 'rich' });
  expect(radio(/^豊か/).checked).toBe(true);
  await waitFor(() => expect(currentExpressiveness()).toBe('rich'));

  fireEvent.click(radio(/^静寂/));
  expect(backend.invoke).toHaveBeenLastCalledWith('set_expressiveness', { level: 'quiet' });
  await waitFor(() => expect(currentExpressiveness()).toBe('quiet'));
  expect(radio(/^静寂/).checked).toBe(true);
});

it('保存できなければ選ぶ前の値に戻り、失敗を知らせる', async () => {
  backend.invoke.mockRejectedValue(new Error('設定を保存できませんでした'));
  render(
    <>
      <ExpressivenessSection />
      <ToastViewport />
    </>,
  );
  fireEvent.click(radio(/^静寂/));
  expect(radio(/^静寂/).checked).toBe(true);
  // jsdom は popover を開かないので、隠れた要素も含めて失敗のトーストを探す
  const alert = await screen.findByRole('alert', { hidden: true });
  expect(alert.textContent).toContain('設定を保存できませんでした');
  expect(radio(/^標準/).checked).toBe(true);
  expect(radio(/^静寂/).checked).toBe(false);
  expect(currentExpressiveness()).toBe('standard');
});

it('選んでいる言語で表示する', () => {
  applyLanguage('en');
  render(<ExpressivenessSection />);
  expect(screen.getByRole('group', { name: 'How decoration, motion, and sound are used' })).toBeTruthy();
  expect(screen.getAllByRole('radio').map((input) => input.parentElement?.textContent)).toEqual([
    'QuietNo decoration, motion, or signature tones.',
    'StandardUses decoration and motion sparingly.',
    'RichUses decoration and motion freely at emotional moments.',
  ]);
});
