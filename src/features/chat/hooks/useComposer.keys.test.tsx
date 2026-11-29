// @vitest-environment jsdom
// 入力欄の Enter: 押しっぱなしで続けて届く Enter（repeat）は送らず、改行も入れない
import { useRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { composerDrafts } from '../draftStore';
import { sendMessage } from '../store';
import { useComposer } from './useComposer';
import { useComposerAttachments } from './useComposerAttachments';

vi.mock('../store', () => ({ sendMessage: vi.fn() }));

function Input() {
  const ref = useRef<HTMLTextAreaElement>(null);
  const files = useComposerAttachments('c');
  const composer = useComposer('c', [], ref, files);
  return (
    <textarea
      aria-label="draft"
      ref={ref}
      value={composer.text}
      onChange={composer.onChange}
      onKeyDown={composer.onKeyDown}
    />
  );
}

const box = () => screen.getByRole<HTMLTextAreaElement>('textbox');

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {} });
});
afterEach(() => {
  cleanup();
  composerDrafts.retainChannels([]);
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('ignores a repeated Enter: nothing is sent and no line break goes in', () => {
  render(<Input />);
  fireEvent.change(box(), { target: { value: '@ハル ' } });
  // fireEvent は preventDefault されたら false を返す（改行を入れる既定の動きが止まった）
  expect(fireEvent.keyDown(box(), { key: 'Enter', repeat: true })).toBe(false);
  expect(sendMessage).not.toHaveBeenCalled();
  expect(box().value).toBe('@ハル ');
});

it('sends on a single Enter press', () => {
  render(<Input />);
  fireEvent.change(box(), { target: { value: '@ハル ' } });
  expect(fireEvent.keyDown(box(), { key: 'Enter', repeat: false })).toBe(false);
  expect(sendMessage).toHaveBeenCalledTimes(1);
  expect(sendMessage).toHaveBeenCalledWith('c', '@ハル', []);
  expect(box().value).toBe('');
});

it('still lets Shift+Enter (also when held) through as a line break', () => {
  render(<Input />);
  fireEvent.change(box(), { target: { value: 'a' } });
  expect(fireEvent.keyDown(box(), { key: 'Enter', shiftKey: true, repeat: true })).toBe(true);
  expect(sendMessage).not.toHaveBeenCalled();
});
