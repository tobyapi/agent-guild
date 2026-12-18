// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Expressiveness, Message } from '@/shared/types/domain';
import { MIN_SOUND_GAP_MS } from './model/incoming';
import { motifFor } from './model/motif';
import { DEFAULT_SOUND_PREFERENCES } from './model/preferences';
import { AMBIENT_VOLUME_RATIO, playMessageSound, previewMotif, setSoundPreferences } from './store';

const mocks = vi.hoisted(() => {
  const level: { current: Expressiveness } = { current: 'standard' };
  return { playMotif: vi.fn(), playSound: vi.fn(), level };
});
vi.mock('./audio/player', () => ({
  playMotif: mocks.playMotif,
  playSound: mocks.playSound,
  unlockAudioOnGesture: vi.fn(),
}));
vi.mock('@/features/runtime', () => ({ currentExpressiveness: () => mocks.level.current }));

const message = (overrides: Partial<Message> = {}): Message => ({
  id: 'm1',
  seq: 1,
  channelId: 'c',
  authorId: 'hal',
  content: 'できました',
  attachments: [],
  kind: 'chat',
  mentions: [],
  replyToId: null,
  rootId: 'm1',
  depth: 1,
  delegationId: null,
  createdAt: 1,
  ...overrides,
});

const hal = { seed: 'hal', motif: null };
let now = 1_000_000;
let focused = false;

beforeEach(() => {
  vi.useFakeTimers();
  // 前のテストで鳴らした音との間隔をあける
  now += MIN_SOUND_GAP_MS * 10;
  vi.setSystemTime(now);
  focused = false;
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused);
  mocks.level.current = 'standard';
  setSoundPreferences({ ...DEFAULT_SOUND_PREFERENCES, message: 'pop', mention: 'bell', motif: true, volume: 0.5 });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
  setSoundPreferences(DEFAULT_SOUND_PREFERENCES);
});

describe('playMessageSound', () => {
  it('音色がオンなら、ふつうの返信を発言者の音色（おまかせは ID から）で、設定した音量で鳴らす', () => {
    playMessageSound(message(), 'あなた', hal);
    expect(mocks.playMotif).toHaveBeenCalledExactlyOnceWith(motifFor('hal', null), 0.5);
    expect(mocks.playSound).not.toHaveBeenCalled();
  });

  it('人格で決めた音色は、そのとおりに鳴らす', () => {
    playMessageSound(message(), 'あなた', { seed: 'hal', motif: { timbre: 'bell', notes: [3, 10] } });
    expect(mocks.playMotif).toHaveBeenCalledExactlyOnceWith({ timbre: 'bell', notes: [3, 10] }, 0.5);
  });

  it('自分宛ては設定した音のまま鳴らし、発言者が分からなければ返信の音で鳴らす', () => {
    playMessageSound(message({ content: '@あなた 見てください' }), 'あなた', hal);
    expect(mocks.playSound).toHaveBeenLastCalledWith('bell', 0.5);
    vi.setSystemTime(now + MIN_SOUND_GAP_MS);
    playMessageSound(message(), 'あなた');
    expect(mocks.playSound).toHaveBeenLastCalledWith('pop', 0.5);
    expect(mocks.playMotif).not.toHaveBeenCalled();
  });

  it('続けて届いた返信は、音色でも間隔をあける', () => {
    playMessageSound(message(), 'あなた', hal);
    vi.setSystemTime(now + MIN_SOUND_GAP_MS - 1);
    playMessageSound(message({ id: 'm2' }), 'あなた', { seed: 'gear', motif: null });
    expect(mocks.playMotif).toHaveBeenCalledTimes(1);
    vi.setSystemTime(now + MIN_SOUND_GAP_MS);
    playMessageSound(message({ id: 'm3' }), 'あなた', { seed: 'gear', motif: null });
    expect(mocks.playMotif).toHaveBeenLastCalledWith(motifFor('gear', null), 0.5);
  });

  it('アンビエント: 見ているあいだは、発言者の音色をごく小さな音量で鳴らす', () => {
    setSoundPreferences({ ...DEFAULT_SOUND_PREFERENCES, ambient: true, volume: 0.5 });
    focused = true;
    playMessageSound(message(), 'あなた', hal);
    expect(mocks.playMotif).toHaveBeenCalledExactlyOnceWith(motifFor('hal', null), 0.5 * AMBIENT_VOLUME_RATIO);
    expect(AMBIENT_VOLUME_RATIO).toBeLessThanOrEqual(0.2);
  });

  it('表現の豊かさが静寂なら、音色もアンビエントも使わない（設定で選んだ音だけ）', () => {
    mocks.level.current = 'quiet';
    playMessageSound(message(), 'あなた', hal);
    expect(mocks.playSound).toHaveBeenCalledExactlyOnceWith('pop', 0.5);

    setSoundPreferences({ ...DEFAULT_SOUND_PREFERENCES, ambient: true });
    focused = true;
    vi.setSystemTime(now + MIN_SOUND_GAP_MS * 2);
    playMessageSound(message(), 'あなた', hal);
    expect(mocks.playMotif).not.toHaveBeenCalled();
  });
});

describe('previewMotif', () => {
  it('設定がオフでも静寂でも、いまの音量で鳴らす', () => {
    setSoundPreferences({ ...DEFAULT_SOUND_PREFERENCES, volume: 0.3 });
    mocks.level.current = 'quiet';
    previewMotif({ seed: 'hal', motif: { timbre: 'marimba', notes: [7, 12] } });
    expect(mocks.playMotif).toHaveBeenCalledExactlyOnceWith({ timbre: 'marimba', notes: [7, 12] }, 0.3);
  });
});
