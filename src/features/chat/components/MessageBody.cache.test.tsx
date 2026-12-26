// @vitest-environment jsdom
import { cleanup, render, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { createRenderCache, useMessageRenderer } from '../hooks/useMessageRenderer';
import * as paths from '../model/localImagePaths';
import * as sanitizer from '../model/sanitize';
import { MessageBody } from './MessageBody';

vi.mock('./LocalImageView', () => ({
  LocalImageView: ({ image, agentId }: { image: paths.LocalImagePath; agentId: string | null }) => (
    <span>
      {agentId}:{image.path}
    </span>
  ),
}));

const ROOM = { roles: [] };

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('再マウントでは無害化済みの HTML だけを再利用し、差し込み先は作り直す', () => {
  const sanitize = vi.spyOn(sanitizer, 'sanitizeHtml');
  const content = '<span data-embed="image">raw</span>\n\n```ts\nconst x = 1;\n```';
  function Body() {
    return <MessageBody render={useMessageRenderer(ROOM)} content={content} />;
  }
  const first = render(<Body />);
  const html = first.container.innerHTML;
  const button = first.getByRole('button');
  first.unmount();
  const second = render(<Body />);
  expect(second.container.innerHTML).toBe(html);
  expect(second.getByRole('button')).not.toBe(button);
  expect(second.container.querySelector('[data-embed="image"]')).toBeNull();
  expect(sanitize).toHaveBeenCalledTimes(1);
});

it('同じ :path を2件並べても ID と参照を分離し、再描画で採番し直さない', () => {
  const content = ':path[曲線]{d="M10,85 Q300,10 580,85" size=2.4}';
  const { result } = renderHook(() => useMessageRenderer(ROOM));
  const bodies = () => [1, 2].map((key) => <MessageBody key={key} content={content} render={result.current} />);
  const view = render(<>{bodies()}</>);
  const svgs = [...view.container.querySelectorAll('svg')];
  expect(svgs).toHaveLength(2);
  const ids = svgs.map((node) => node.querySelector('path')!.id);
  expect(new Set(ids).size).toBe(2);
  svgs.forEach((node, i) => expect(node.querySelector('textPath')?.getAttribute('href')).toBe('#' + ids[i]));
  view.rerender(<>{bodies()}</>);
  expect(view.container.querySelector('svg')).toBe(svgs[0]);
});

it('画像パスは起点と本文ごとに抽出し、人間に相対パスを流用しない', () => {
  const extract = vi.spyOn(paths, 'findLocalImagePaths');
  const props = { content: '![例](out/img.png)', render: () => '' };
  const view = render(<MessageBody {...props} agentId="a" />);
  expect(view.container.textContent).toBe('a:out/img.png');
  view.rerender(<MessageBody {...props} agentId="b" />);
  expect(view.container.textContent).toBe('b:out/img.png');
  view.rerender(<MessageBody {...props} />);
  expect(view.container.textContent).toBe('');
  view.rerender(<MessageBody {...props} agentId="a" />);
  expect(view.container.textContent).toBe('a:out/img.png');
  expect(extract).toHaveBeenCalledTimes(3);
});

it('キーと値の合計で追い出し、上限を超える単体は入れず、空文字も再利用する', () => {
  const cache = createRenderCache<string>(8, (s) => s.length);
  const compute = vi.fn(() => 'x');
  cache('a', compute);
  cache('b', compute);
  cache('a', compute);
  cache('c', compute);
  cache('large', compute);
  cache('large', compute);
  cache('a', compute);
  expect(compute).toHaveBeenCalledTimes(5);
  expect(cache('b', compute)).toBe('x');
  expect(compute).toHaveBeenCalledTimes(6);
  expect(cache('z', () => '')).toBe('');
  expect(cache('z', compute)).toBe('');
});

it('小さい項目の件数にも上限を設け、押し出された本文を再び無害化する', () => {
  const sanitize = vi.spyOn(sanitizer, 'sanitizeHtml');
  const { result } = renderHook(() => useMessageRenderer(ROOM));
  const content = '**最初**';
  const first = result.current(content);
  for (let i = 0; i < 1024; i++) result.current('号' + i);
  expect(result.current(content)).toBe(first);
  expect(sanitize).toHaveBeenCalledTimes(1026);
});
