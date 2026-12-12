// @vitest-environment jsdom
import { fireEvent, screen } from '@testing-library/react';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { bootApp, closeApp } from './appFlow.test-support';
import styles from './AppShell.module.css';

const lamp = 'guild-lamp 2s ease-in-out infinite';
let focused = true;
let visibility: DocumentVisibilityState = 'hidden';

beforeAll(async () => {
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  document.documentElement.style.setProperty('--animation-lamp', lamp);
  await bootApp();
});

afterAll(() => {
  closeApp();
  document.documentElement.style.removeProperty('--animation-lamp');
  vi.restoreAllMocks();
});

it('only resumes the mascot and working lights when the window is both visible and focused', () => {
  const log = screen.getByRole('log');
  const shell = log.closest<HTMLElement>('.' + styles.shell)!;
  const check = (paused: boolean) => {
    expect(shell.style.getPropertyValue('--mascot-play-state')).toBe(paused ? 'paused' : '');
    expect(shell.style.getPropertyValue('--animation-lamp')).toBe(paused ? lamp + ' paused' : '');
    expect(log.isConnected).toBe(true);
  };
  check(true);
  fireEvent(window, new Event('focus'));
  check(true);
  visibility = 'visible';
  fireEvent(document, new Event('visibilitychange'));
  check(false);

  focused = false;
  fireEvent(window, new Event('blur'));
  check(true);
  visibility = 'hidden';
  fireEvent(document, new Event('visibilitychange'));
  visibility = 'visible';
  fireEvent(document, new Event('visibilitychange'));
  check(true);
  focused = true;
  fireEvent(window, new Event('focus'));
  check(false);
});
