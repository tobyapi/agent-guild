import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const shellCss = readFileSync(new URL('./AppShell.module.css', import.meta.url), 'utf8');

it('composes the two glass settings on the shell without a separate full-window image filter', () => {
  const backdropCss = readFileSync(new URL('../shared/ui/theme/ThemeBackdrop.module.css', import.meta.url), 'utf8');
  expect(backdropCss).not.toMatch(/^\s*(?:backdrop-)?filter:/m);
  expect(shellCss).toContain('backdrop-filter: var(--glass-pane-filter) blur(var(--glass-background-blur));');
});

it('has no member column (the right panel was removed) and hides the sidebar at 760px', () => {
  expect(shellCss).not.toContain('member-panel');
  expect(shellCss).not.toContain('data-members');
  const mobile = shellCss.split('@media (max-width: 760px)')[1]?.split(':global')[0];
  expect(mobile).toContain('.columns > :first-child');
  expect(mobile).toContain('display: none');
});
