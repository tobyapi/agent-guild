// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Expressiveness } from '@/shared/types/domain';
import { DEFAULT_SOUND_PREFERENCES, parseSoundPreferences, SOUND_STORAGE_KEY } from '../model/preferences';
import { setSoundPreferences, useSoundStore } from '../store';
import { SoundSection } from './SoundSection';

const mocks = vi.hoisted(() => {
  const level: { current: Expressiveness } = { current: 'standard' };
  return { playMotif: vi.fn(), level };
});
vi.mock('../api', () => ({
  getDesktopNotifications: () => Promise.resolve(true),
  setDesktopNotifications: () => Promise.resolve(null),
}));
vi.mock('../audio/player', () => ({
  playMotif: mocks.playMotif,
  playSound: vi.fn(),
  unlockAudioOnGesture: vi.fn(),
}));
vi.mock('@/features/runtime', () => ({
  useExpressiveness: () => mocks.level.current,
  currentExpressiveness: () => mocks.level.current,
}));

beforeEach(() => {
  mocks.level.current = 'standard';
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  setSoundPreferences(DEFAULT_SOUND_PREFERENCES);
});

it('エージェントごとの音色とアンビエントは既定でオフで、切り替えると設定に入り保存される', () => {
  render(<SoundSection />);
  const motif = screen.getByRole('switch', { name: 'エージェントごとの音色で鳴らす' });
  const ambient = screen.getByRole('switch', { name: 'アンビエント' });
  expect(motif.getAttribute('aria-checked')).toBe('false');
  expect(ambient.getAttribute('aria-checked')).toBe('false');

  fireEvent.click(motif);
  expect(useSoundStore.getState().preferences).toMatchObject({ motif: true, ambient: false });
  fireEvent.click(ambient);
  expect(useSoundStore.getState().preferences).toMatchObject({ motif: true, ambient: true });
  expect(motif.getAttribute('aria-checked')).toBe('true');
  expect(ambient.getAttribute('aria-checked')).toBe('true');
  expect(parseSoundPreferences(localStorage.getItem(SOUND_STORAGE_KEY))).toMatchObject({ motif: true, ambient: true });

  fireEvent.click(ambient);
  expect(useSoundStore.getState().preferences.ambient).toBe(false);
});

it('2つのスイッチには、何が起きるかの説明が結びついている', () => {
  render(<SoundSection />);
  const described = (name: string) => {
    const id = screen.getByRole('switch', { name }).getAttribute('aria-describedby') ?? '';
    return document.getElementById(id)?.textContent ?? '';
  };
  expect(described('エージェントごとの音色で鳴らす')).toContain('返信の音が「なし」のときは鳴りません');
  expect(described('アンビエント')).toContain('ウィンドウを見ているあいだも');
});

it('音色の例は、音色ごとのボタンから、設定に関係なくいまの音量で鳴らす', () => {
  setSoundPreferences({ volume: 0.4 });
  render(<SoundSection />);
  const group = screen.getByRole('group', { name: '音色の例を聞く' });
  const buttons = within(group).getAllByRole('button');
  expect(buttons.map((button) => button.textContent)).toEqual(['マリンバ', 'ベル', 'ピッツィカート', '木琴']);

  fireEvent.click(within(group).getByRole('button', { name: 'ベル' }));
  expect(mocks.playMotif).toHaveBeenLastCalledWith({ timbre: 'bell', notes: [12, 16] }, 0.4);
  fireEvent.click(within(group).getByRole('button', { name: '木琴' }));
  expect(mocks.playMotif).toHaveBeenLastCalledWith({ timbre: 'xylophone', notes: [12, 16] }, 0.4);
});

it('表現の豊かさが静寂のあいだは、音色が鳴らないことを知らせる', () => {
  const view = render(<SoundSection />);
  expect(screen.queryByText(/静寂/)).toBeNull();
  view.unmount();

  mocks.level.current = 'quiet';
  render(<SoundSection />);
  expect(screen.getByText('表現の豊かさが「静寂」のあいだは、エージェントごとの音色は鳴りません。')).toBeTruthy();
});
