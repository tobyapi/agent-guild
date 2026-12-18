// 通知の音の好みの保持（localStorage。使えない環境では保存せずに、この起動のあいだだけ使う）と、届いた発言で鳴らす入口。
import { create } from 'zustand';
import { currentExpressiveness } from '@/features/runtime';
import type { Message } from '@/shared/types/domain';
import { playMotif, playSound, unlockAudioOnGesture } from './audio/player';
import { cueForMessage } from './model/incoming';
import { motifFor } from './model/motif';
import type { MotifSource } from './model/motif';
import { parseSoundPreferences, serializeSoundPreferences, SOUND_STORAGE_KEY } from './model/preferences';
import type { SoundName, SoundPreferences } from './model/preferences';

/** アンビエント（見ているあいだ）の音量: 設定した音量に対する割合 */
export const AMBIENT_VOLUME_RATIO = 0.15;

export const useSoundStore = create<{ preferences: SoundPreferences }>()(() => ({
  preferences: parseSoundPreferences(readStored()),
}));

let lastPlayedAt = Number.NEGATIVE_INFINITY;

function readStored(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(SOUND_STORAGE_KEY);
  } catch {
    return null;
  }
}

function windowFocused(): boolean {
  return typeof document !== 'undefined' && document.hasFocus();
}

function hasAnySound({ message, mention, volume, ambient }: SoundPreferences): boolean {
  return volume > 0 && (message !== 'off' || mention !== 'off' || ambient);
}

/** 起動時に1回: 最初の操作で音の準備をしておく（音を使う設定のときだけ） */
export function initSounds(): void {
  unlockAudioOnGesture(() => hasAnySound(useSoundStore.getState().preferences));
}

export function setSoundPreferences(patch: Partial<SoundPreferences>): void {
  const preferences = { ...useSoundStore.getState().preferences, ...patch };
  useSoundStore.setState({ preferences });
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, serializeSoundPreferences(preferences));
  } catch {
    // 保存できなくても、この起動のあいだは使える
  }
}

/** 試聴: 設定に関係なく、いまの音量で1回鳴らす */
export function previewSound(name: SoundName): void {
  playSound(name, useSoundStore.getState().preferences.volume);
}

/** 音色の試聴: 設定にも表現の豊かさにも関係なく、いまの音量で1回鳴らす */
export function previewMotif(source: MotifSource): void {
  playMotif(motifFor(source.seed, source.motif), useSoundStore.getState().preferences.volume);
}

/**
 * message-created で届いた発言に、設定に合えば音を鳴らす（myName は自分のプロフィールの名前）。
 * speaker は発言したエージェントの音色の材料（エージェントの一覧にいない発言者なら渡さない）。
 */
export function playMessageSound(message: Message, myName: string, speaker?: MotifSource): void {
  const { preferences } = useSoundStore.getState();
  const now = Date.now();
  const cue = cueForMessage(message, preferences, {
    myName,
    focused: windowFocused(),
    sinceLastMs: now - lastPlayedAt,
    hasMotif: speaker !== undefined,
    quiet: currentExpressiveness() === 'quiet',
  });
  if (cue === null) return;
  lastPlayedAt = now;
  if (cue.kind === 'voice') {
    playSound(cue.name, preferences.volume);
  } else if (speaker) {
    const ratio = cue.ambient ? AMBIENT_VOLUME_RATIO : 1;
    playMotif(motifFor(speaker.seed, speaker.motif), preferences.volume * ratio);
  }
}
