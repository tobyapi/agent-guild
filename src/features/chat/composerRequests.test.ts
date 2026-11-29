import { afterEach, expect, it, vi } from 'vitest';
import { onMentionRequest, requestMention } from './composerRequests';

const request = { author: { id: 'a', name: 'ハル' }, everyone: [{ id: 'a', name: 'ハル' }] };
const disposers: Array<() => void> = [];
const register = (channelId: string, receiver: () => void) => disposers.push(onMentionRequest(channelId, receiver));
afterEach(() => disposers.splice(0).forEach((dispose) => dispose()));

it('calls the receiver of the channel right away and does nothing without one', () => {
  const receiver = vi.fn();
  register('c', receiver);
  expect(requestMention('d', request)).toBe(false);
  expect(receiver).not.toHaveBeenCalled();
  expect(requestMention('c', request)).toBe(true);
  expect(receiver).toHaveBeenCalledWith(request);
});

it('does not keep a request for a receiver registered later', () => {
  expect(requestMention('c', request)).toBe(false);
  const receiver = vi.fn();
  register('c', receiver);
  expect(receiver).not.toHaveBeenCalled();
});

it('removes a receiver only when it is still the registered one', () => {
  const first = vi.fn();
  const second = vi.fn();
  const disposeFirst = onMentionRequest('c', first);
  register('c', second);
  disposeFirst();
  requestMention('c', request);
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
});
