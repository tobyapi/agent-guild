// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';
import { renderDiagram, type DiagramTheme } from './mermaid';

const draw = vi.hoisted(() =>
  vi.fn((id: string, source: string) =>
    Promise.resolve({
      svg: `<svg id="${id}" aria-labelledby="${id}-label"><style>#${id}{fill:url(#${id}-p)}</style><title id="${id}-label">${source}</title><path id="${id}-p"/><use href="#${id}-p"/></svg>`,
    }),
  ),
);
vi.mock('mermaid', () => ({ default: { initialize: vi.fn(), parse: () => true, render: draw } }));
beforeEach(() => {
  draw.mockClear();
});

async function svg(source: string, theme: DiagramTheme = 'dark') {
  const result = await renderDiagram(source, theme);
  if (!result.ok) throw Error('diagram');
  return result.svg;
}

it('同図を同時に表示しても CSS・ARIA・href は各図の ID を参照し、ラベルは変えない', async () => {
  const source = 'guild-mermaid-1';
  const [a, b] = await Promise.all([svg(source), svg(source)]);
  expect(draw).toHaveBeenCalledTimes(1);
  expect(a).not.toBe(b);
  const root = document.createElement('div');
  root.innerHTML = a + b;
  const ids = [...root.querySelectorAll('[id]')].map((n) => n.id);
  expect(new Set(ids).size).toBe(6);
  for (const node of root.querySelectorAll('svg')) {
    expect(node.querySelector('title')?.textContent).toBe(source);
    expect(node.querySelector('style')?.textContent).toBe(`#${node.id}{fill:url(#${node.id}-p)}`);
    expect(node.getAttribute('aria-labelledby')).toBe(node.querySelector('title')?.id);
    expect(node.querySelector('use')?.getAttribute('href')).toBe('#' + node.querySelector('path')?.id);
  }
  await svg(source, 'light');
  await svg(source, 'dark');
  expect(draw).toHaveBeenCalledTimes(2);
});

it('別採番の ID や失敗した図は共有しない', async () => {
  draw.mockImplementationOnce((id) => Promise.resolve({ svg: `<svg id="${id}"><g id="actor0"/></svg>` }));
  await svg('sequence');
  await svg('sequence');
  draw.mockRejectedValueOnce(new Error());
  expect(await renderDiagram('retry', 'dark')).toEqual({ ok: false });
  await svg('retry');
  expect(draw).toHaveBeenCalledTimes(4);
});

it('32枚を超えると直近の図を残し、追い出された図は再描画する', async () => {
  for (let i = 0; i < 32; i++) await svg('diagram-' + i);
  await svg('diagram-0');
  await svg('diagram-32');
  await svg('diagram-0');
  expect(draw).toHaveBeenCalledTimes(33);
  expect(await svg('diagram-1')).toContain('diagram-1');
  expect(draw).toHaveBeenCalledTimes(34);
});
