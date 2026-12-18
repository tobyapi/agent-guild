import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = readFileSync(new URL('./MascotScene.module.css', import.meta.url), 'utf8');

it('animates only while working, respects the shell pause and keeps reduced motion static', () => {
  const [normal, reduced] = css.split('@media (prefers-reduced-motion: reduce)');
  const working = ".scene[data-mascot-state='working'] .float";
  expect(normal?.match(/animation:/g)).toHaveLength(1);
  expect(normal?.split(".scene[data-mascot-state='idle'] .float")[1]?.split('}')[0]).toContain('translateZ(0)');
  const motion = normal?.split(working)[1]?.split('}')[0];
  expect(motion).toContain('animation: mascot-working 1.15s ease-in-out infinite;');
  expect(motion).toContain('animation-play-state: var(--mascot-play-state, running);');
  expect(reduced?.split(working)[1]?.split('}')[0]).toContain('animation: none;');
});

it('stops the working motion while expressiveness is quiet, after the working rule so it wins', () => {
  const [normal] = css.split('@media (prefers-reduced-motion: reduce)');
  const calm = normal?.split('.scene[data-calm] .float')[1]?.split('}')[0];
  expect(calm).toContain('animation-name: none;');
  expect(normal?.indexOf('.scene[data-calm] .float')).toBeGreaterThan(
    normal?.indexOf(".scene[data-mascot-state='working'] .float") ?? Infinity,
  );
});
