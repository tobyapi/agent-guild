// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { DEFAULT_MASCOT_LAYOUT } from '@/shared/theme/mascot';
import { defaultAppearance } from '@/shared/theme/registry';
import { appearanceHarness, storedLibrary } from './appearance.test-support';
import { DEFAULT_MASCOT_OPTIONS } from './model/mascotOptions';
import { LIBRARY_KEY } from './themeLibrary';

/** mascot を持つ v3 の保存値（mascot を渡さなければ、その項目のない保存） */
function libraryWithMascot(mascot?: unknown): string {
  return JSON.stringify({ version: 3, themes: [], active: defaultAppearance(), previous: null, mascot });
}

function storedMascot(raw: string | undefined): unknown {
  return (JSON.parse(raw ?? '{}') as { mascot?: unknown }).mascot;
}

it('reads only the v3 library and retains its version 2 preference', () => {
  const active = { ...defaultAppearance(), accentOverride: 'sky', schemePreference: 'light' };
  const h = appearanceHarness({ [LIBRARY_KEY]: storedLibrary(active), 'agent-guild.appearance.v2': 'broken' });
  h.controller.init();
  expect(h.storage.getItem.mock.calls).toEqual([[LIBRARY_KEY]]);
  expect(h.controller.store.getState().active).toEqual(active);
});
it('initializes the library with the first-run default', () => {
  const h = appearanceHarness({ 'agent-guild.theme': 'light' });
  h.controller.init();
  expect(h.storage.getItem.mock.calls).toEqual([[LIBRARY_KEY]]);
  expect(h.controller.store.getState().active).toEqual(defaultAppearance());
});

it('reads mascot settings saved before the spotlight option existed as spotlight off', () => {
  const layout = { ...DEFAULT_MASCOT_LAYOUT, mascot: { x: 10, y: 20, size: 90 } };
  const before = { enabled: false, source: { kind: 'agent', id: 'agent-1' }, layout };
  const h = appearanceHarness({ [LIBRARY_KEY]: libraryWithMascot(before) });
  h.controller.init();
  expect(h.controller.store.getState().mascot).toEqual({ ...before, spotlight: false });
  expect(h.environment.warn).not.toHaveBeenCalled();

  const none = appearanceHarness({ [LIBRARY_KEY]: libraryWithMascot() });
  none.controller.init();
  expect(none.controller.store.getState().mascot).toBe(DEFAULT_MASCOT_OPTIONS);
  expect(DEFAULT_MASCOT_OPTIONS.spotlight).toBe(false);
});

it('round-trips the spotlight option through the v3 library without changing its version', () => {
  const h = appearanceHarness({ [LIBRARY_KEY]: libraryWithMascot() });
  h.controller.init();
  const mascot = { ...h.controller.store.getState().mascot, spotlight: true };
  expect(h.controller.setMascot(mascot)).toBe(true);
  const raw = h.values.get(LIBRARY_KEY);
  expect(JSON.parse(raw ?? '{}')).toMatchObject({ version: 3, mascot: { enabled: true, spotlight: true } });

  const restarted = appearanceHarness({ [LIBRARY_KEY]: raw ?? '' });
  restarted.controller.init();
  expect(restarted.controller.store.getState().mascot).toEqual(mascot);
  expect(restarted.controller.store.getState().readOnly).toBe(false);

  expect(restarted.controller.setMascot({ ...mascot, spotlight: false })).toBe(true);
  expect(storedMascot(restarted.values.get(LIBRARY_KEY))).toMatchObject({ spotlight: false });
});

it.each(['yes', 1, null, { on: true }])('treats a broken spotlight value %j as off and keeps the rest', (spotlight) => {
  const saved = { enabled: true, source: { kind: 'default' }, layout: DEFAULT_MASCOT_LAYOUT, spotlight };
  const h = appearanceHarness({ [LIBRARY_KEY]: libraryWithMascot(saved) });
  h.controller.init();
  expect(h.controller.store.getState().mascot).toEqual({ ...saved, spotlight: false });
});
