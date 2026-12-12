import { act } from '@testing-library/react';
import { expect, vi } from 'vitest';

export const observed = new Map<Element, (near: boolean) => void>();
class Observer {
  constructor(
    private notify: (entries: { isIntersecting: boolean }[]) => void,
    readonly options: IntersectionObserverInit,
  ) {}
  observe(node: Element) {
    expect(this.options.rootMargin).toBe('256px 0px');
    observed.set(node, (near) => this.notify([{ isIntersecting: near }]));
    this.disconnect = () => {
      observed.delete(node);
    };
  }
  disconnect() {}
}

let serial = 0;
export const create = vi.fn((blob: Blob) => 'blob:' + blob.size + '-' + ++serial);
export const revoke = vi.fn<(url: string) => void>();

export async function nearby(near: boolean) {
  await act(async () => {
    for (const emit of observed.values()) emit(near);
    await Promise.resolve();
  });
}

export function stubImageEnvironment() {
  vi.stubGlobal('IntersectionObserver', Observer);
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = create;
      static revokeObjectURL = revoke;
    },
  );
}

export function expectImagesReleased() {
  expect(observed.size).toBe(0);
  expect(revoke.mock.calls.map(([url]) => url).sort()).toEqual(
    create.mock.results.map(({ value }) => String(value)).sort(),
  );
}
