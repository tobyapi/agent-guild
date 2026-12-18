// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Expressiveness, Motif } from '@/shared/types/domain';
import { motifFor, noteName } from '../model/motif';
import { DEFAULT_SOUND_PREFERENCES } from '../model/preferences';
import { setSoundPreferences } from '../store';
import { MotifField } from './MotifField';

const mocks = vi.hoisted(() => {
  const level: { current: Expressiveness } = { current: 'standard' };
  return { playMotif: vi.fn(), level };
});
vi.mock('../audio/player', () => ({
  playMotif: mocks.playMotif,
  playSound: vi.fn(),
  unlockAudioOnGesture: vi.fn(),
}));
vi.mock('@/features/runtime', () => ({
  useExpressiveness: () => mocks.level.current,
  currentExpressiveness: () => mocks.level.current,
}));

const SEED = 'agent-hal';
const auto = motifFor(SEED, null);
const onChange = vi.fn<(value: Motif | null) => void>();

const timbreSelect = () => screen.getByRole('combobox', { name: '固有の音色' });

function Harness({ initial, seed = SEED }: { initial: Motif | null; seed?: string | null }) {
  const [value, setValue] = useState(initial);
  return (
    <MotifField
      value={value}
      seed={seed}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
    />
  );
}

beforeEach(() => {
  mocks.level.current = 'standard';
  setSoundPreferences({ ...DEFAULT_SOUND_PREFERENCES, message: 'pop', motif: true, volume: 0.5 });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  setSoundPreferences(DEFAULT_SOUND_PREFERENCES);
});

it('おまかせでは、seed から決まる音色と2音を見せ、2音の選択は出さない', () => {
  render(<Harness initial={null} />);
  expect(screen.getByRole('group', { name: '固有の音色' })).toBeTruthy();
  expect(timbreSelect()).toHaveProperty('value', '');
  expect(screen.getByText(new RegExp(`${noteName(auto.notes[0])} → ${noteName(auto.notes[1])}`))).toBeTruthy();
  expect(screen.queryByLabelText('1音目')).toBeNull();
  expect(screen.queryByText(/鳴りません/)).toBeNull();
});

it('音色を選ぶと、おまかせの2音を引き継いで自分で決めた音色になり、2音を名前で選べる', () => {
  render(<Harness initial={null} />);
  fireEvent.change(timbreSelect(), { target: { value: 'bell' } });
  expect(onChange).toHaveBeenLastCalledWith({ timbre: 'bell', notes: auto.notes });

  const first = screen.getByLabelText<HTMLSelectElement>('1音目');
  expect(first.value).toBe(String(auto.notes[0]));
  expect(first.options).toHaveLength(25);
  expect(first.options[0]?.textContent).toBe('C4');
  expect(first.options[24]?.textContent).toBe('C6');

  fireEvent.change(first, { target: { value: '0' } });
  expect(onChange).toHaveBeenLastCalledWith({ timbre: 'bell', notes: [0, auto.notes[1]] });
  fireEvent.change(screen.getByLabelText('2音目'), { target: { value: '24' } });
  expect(onChange).toHaveBeenLastCalledWith({ timbre: 'bell', notes: [0, 24] });
});

it('保存前のエージェントのおまかせは、保存したときに決まると伝え、試聴させない', () => {
  render(<Harness initial={null} seed={null} />);
  expect(screen.getByText(/保存したとき/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /試聴/ })).toBeNull();

  fireEvent.change(timbreSelect(), { target: { value: 'marimba' } });
  expect(onChange).toHaveBeenLastCalledWith({ timbre: 'marimba', notes: motifFor('', null).notes });
  expect(screen.getByRole('button', { name: /試聴/ })).toBeTruthy();
});

it('おまかせに戻すと null になる', () => {
  render(<Harness initial={{ timbre: 'xylophone', notes: [4, 9] }} />);
  expect(timbreSelect()).toHaveProperty('value', 'xylophone');
  expect(screen.getByLabelText('2音目')).toHaveProperty('value', '9');
  fireEvent.change(timbreSelect(), { target: { value: '' } });
  expect(onChange).toHaveBeenLastCalledWith(null);
  expect(screen.queryByLabelText('1音目')).toBeNull();
});

it('試聴は、通知の設定がオフでも、いまの音量でそのモチーフを鳴らす', () => {
  setSoundPreferences({ ...DEFAULT_SOUND_PREFERENCES, volume: 0.5 });
  render(<Harness initial={{ timbre: 'pizzicato', notes: [7, 12] }} />);
  fireEvent.click(screen.getByRole('button', { name: '固有の音色を試聴' }));
  expect(mocks.playMotif).toHaveBeenCalledWith({ timbre: 'pizzicato', notes: [7, 12] }, 0.5);

  fireEvent.change(timbreSelect(), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: '固有の音色を試聴' }));
  expect(mocks.playMotif).toHaveBeenLastCalledWith(auto, 0.5);
});

it('知らない音色が入っていたら、おまかせとして見せる（値は書き換えない）', () => {
  render(<Harness initial={{ timbre: 'theremin', notes: [1, 2] }} />);
  expect(timbreSelect()).toHaveProperty('value', '');
  expect(screen.queryByLabelText('1音目')).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

it('いまの設定では鳴らないときは、その理由を添える', () => {
  setSoundPreferences(DEFAULT_SOUND_PREFERENCES);
  const view = render(<Harness initial={null} />);
  expect(screen.getByText('いまの通知の設定では、この音色は鳴りません。設定の「通知」で変えられます。')).toBeTruthy();
  view.unmount();

  setSoundPreferences({ ...DEFAULT_SOUND_PREFERENCES, ambient: true });
  mocks.level.current = 'quiet';
  render(<Harness initial={null} />);
  expect(screen.getByText('表現の豊かさが「静寂」のあいだは、エージェントごとの音色は鳴りません。')).toBeTruthy();
});
