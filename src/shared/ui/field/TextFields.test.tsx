// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TextField } from './TextFields';

afterEach(cleanup);

it.each([true, false])('入力中のエラー更新でも同じ欄にフォーカスと説明を保つ (isolateLayout=%s)', (isolateLayout) => {
  const onChange = vi.fn();
  const props = { label: '名前', hint: '64文字まで', onChange, isolateLayout };
  const view = render(<TextField {...props} value="空" />);
  const name = screen.getByRole<HTMLInputElement>('textbox', { name: '名前', description: '64文字まで' });
  name.focus();
  fireEvent.input(name, { target: { value: '' } });
  expect(onChange).toHaveBeenCalledWith('');
  view.rerender(<TextField {...props} value="" error="必須です" />);
  expect(screen.getByRole('textbox', { name: '名前', description: '64文字まで 必須です' })).toBe(name);
  expect(document.activeElement).toBe(name);
  expect(name.getAttribute('aria-invalid')).toBe('true');
  view.rerender(<TextField {...props} value="白竜" />);
  expect(name.value).toBe('白竜');
  expect(name.hasAttribute('aria-invalid')).toBe(false);
  expect(document.activeElement).toBe(name);
});
