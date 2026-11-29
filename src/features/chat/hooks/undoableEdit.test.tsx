// @vitest-environment jsdom
// 取り消しの履歴に載る書き換え: 「そのほか」の「@名前 」と、Enter で送ったあと空にするとき。
// jsdom には execCommand がないので、ブラウザと同じく選択範囲を置き換えて input を出す偽物で確かめる
import { useRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { requestMention } from '../composerRequests';
import { composerDrafts } from '../draftStore';
import { sendMessage } from '../store';
import { useComposer } from './useComposer';
import { useComposerAttachments } from './useComposerAttachments';

vi.mock('../store', () => ({ sendMessage: vi.fn() }));

const haru = { id: 'haru', name: 'ハル' };
const ask = () => act(() => void requestMention('c', { author: haru, everyone: [haru] }));

function Input() {
  const ref = useRef<HTMLTextAreaElement>(null);
  const files = useComposerAttachments('c');
  const composer = useComposer('c', [], ref, files);
  return (
    <>
      <textarea
        aria-label="draft"
        ref={ref}
        value={composer.text}
        onChange={composer.onChange}
        onKeyDown={composer.onKeyDown}
      />
      <button type="button" onClick={composer.submit}>
        send
      </button>
    </>
  );
}

const box = () => screen.getByRole<HTMLTextAreaElement>('textbox');
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const calls: { command: string; start: number; end: number; text: string }[] = [];

/** ブラウザの execCommand('insertText' / 'delete') のまね: フォーカスのある入力欄の選択範囲を置き換え、input を出す */
function fakeExecCommand(works: boolean) {
  return (command: string, _ui?: boolean, text = ''): boolean => {
    const el = document.activeElement;
    if (!works || !(el instanceof HTMLTextAreaElement)) return false;
    const { selectionStart: start, selectionEnd: end, value } = el;
    calls.push({ command, start, end, text });
    const inserted = command === 'delete' ? '' : text;
    fireEvent.input(el, { target: { value: value.slice(0, start) + inserted + value.slice(end) } });
    el.setSelectionRange(start + inserted.length, start + inserted.length);
    return true;
  };
}
const installExecCommand = (works: boolean) =>
  Object.defineProperty(document, 'execCommand', { value: fakeExecCommand(works), configurable: true });

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {} });
  calls.length = 0;
});
afterEach(() => {
  cleanup();
  composerDrafts.retainChannels([]);
  Reflect.deleteProperty(document, 'execCommand');
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

it('types only "@name " in front of the draft, so one undo takes back just that', () => {
  installExecCommand(true);
  render(<Input />);
  type('あとで相談');
  ask();
  expect(calls).toEqual([{ command: 'insertText', start: 0, end: 0, text: '@ハル ' }]);
  expect(box().value).toBe('@ハル あとで相談');
  expect(composerDrafts.text('c')).toBe('@ハル あとで相談');
  expect(box().selectionStart).toBe(box().value.length);
  expect(document.activeElement).toBe(box());
});

it('replaces a draft of only spaces as a whole, and types nothing when the author is already called', () => {
  installExecCommand(true);
  render(<Input />);
  type('  ');
  ask();
  expect(calls).toEqual([{ command: 'insertText', start: 0, end: 2, text: '@ハル ' }]);
  expect(box().value).toBe('@ハル ');
  ask();
  expect(calls).toHaveLength(1);
});

it('falls back to rewriting the draft when execCommand does not work', () => {
  installExecCommand(false);
  render(<Input />);
  type('later');
  ask();
  expect(box().value).toBe('@ハル later');
  expect(composerDrafts.text('c')).toBe('@ハル later');
});

it('clears the box with an undoable delete after sending with Enter', () => {
  installExecCommand(true);
  render(<Input />);
  type('old draft');
  box().focus();
  fireEvent.keyDown(box(), { key: 'Enter' });
  expect(sendMessage).toHaveBeenCalledWith('c', 'old draft', []);
  expect(calls).toEqual([{ command: 'delete', start: 0, end: 9, text: '' }]);
  expect(box().value).toBe('');
  expect(composerDrafts.text('c')).toBe('');
});

it('does not move the focus back to the box when sent from the button', () => {
  installExecCommand(true);
  render(<Input />);
  type('from button');
  const send = screen.getByRole('button', { name: 'send' });
  send.focus();
  fireEvent.click(send);
  expect(sendMessage).toHaveBeenCalledWith('c', 'from button', []);
  expect(calls).toEqual([]);
  expect(box().value).toBe('');
  expect(document.activeElement).toBe(send);
});
