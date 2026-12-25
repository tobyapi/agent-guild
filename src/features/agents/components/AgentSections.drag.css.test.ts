// ドラッグ中の見た目の CSS（試験の動きは AgentSections.drag.test.tsx）
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('枠は区画の内側に引き（隣の区画の見出しにかけない）、写しは不透明', () => {
  const css = readFileSync(new URL('./AgentSections.module.css', import.meta.url), 'utf8');
  const rule = (selector: string) => css.split(`${selector} {`)[1]?.split('}')[0] ?? '';
  expect(rule('.dropOver')).toContain('outline-offset: -2px');
  expect(rule('.dragImage')).toContain('position: fixed');
  expect(rule('.dragImage')).toMatch(/background: var\(--bg-elevated\)/);
  expect(rule('.dropSlot')).toContain('block-size: var(--row-height)');
});
