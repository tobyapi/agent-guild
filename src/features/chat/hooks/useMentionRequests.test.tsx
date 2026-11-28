// @vitest-environment jsdom
// 「そのほか」→ 入力欄: 下書きに「@名前 」を用意してフォーカスする（useComposer の中の useMentionRequests）
import { useRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Agent } from '@/shared/types/domain';
import { requestMention } from '../composerRequests';
import { composerDrafts } from '../draftStore';
import { useComposer } from './useComposer';
import { useComposerAttachments } from './useComposerAttachments';

vi.mock('../store', () => ({ sendMessage: vi.fn() }));

const haru = { id: 'haru', name: 'ハル' };
const everyone = [haru, { id: 'haru2', name: 'ハル2' }];
const ask = (channelId = 'c') => act(() => void requestMention(channelId, { author: haru, everyone }));

function Input({ id }: { id: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const files = useComposerAttachments(id);
  const composer = useComposer(id, [{ agent: { id: 'haru' } as Agent, name: 'ハル', isMember: true }], ref, files);
  return <textarea aria-label="draft" ref={ref} value={composer.text} onChange={composer.onChange} />;
}

const box = () => screen.getByRole<HTMLTextAreaElement>('textbox');
const type = (value: string) => fireEvent.change(box(), { target: { value } });

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {} });
});
afterEach(() => {
  cleanup();
  composerDrafts.retainChannels([]);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('fills an empty draft with "@name ", focuses the box and puts the caret at the end', () => {
  render(<Input id="c" />);
  ask();
  expect(box().value).toBe('@ハル ');
  expect(document.activeElement).toBe(box());
  expect(box().selectionStart).toBe('@ハル '.length);
  expect(composerDrafts.text('c')).toBe('@ハル ');
});

it('adds "@name " in front of a draft without erasing it', () => {
  render(<Input id="c" />);
  type('@ハル2 相談です');
  ask();
  expect(box().value).toBe('@ハル @ハル2 相談です');
  expect(box().selectionStart).toBe(box().value.length);
});

it('only focuses when the draft already calls the author, and leaves no caret move for the next keystroke', () => {
  render(<Input id="c" />);
  type('＠ハル 相談');
  const setSelection = vi.spyOn(HTMLTextAreaElement.prototype, 'setSelectionRange');
  ask();
  expect(box().value).toBe('＠ハル 相談');
  expect(document.activeElement).toBe(box());
  type('＠ハル 相談です');
  expect(setSelection).not.toHaveBeenCalled();
});

it('first takes the value the IME just committed into the draft', () => {
  render(<Input id="c" />);
  // 確定の input より先に要求が届いた（textarea の値だけが新しい）
  box().value = '確定した文';
  ask();
  expect(box().value).toBe('@ハル 確定した文');
});

it('does nothing for another channel or after the box is gone', () => {
  const view = render(<Input id="c" />);
  ask('d');
  expect(box().value).toBe('');
  expect(composerDrafts.text('d')).toBe('');
  view.unmount();
  expect(requestMention('c', { author: haru, everyone })).toBe(false);
  expect(composerDrafts.text('c')).toBe('');
});
