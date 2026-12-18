import { describe, expect, it } from 'vitest';
import type { Message } from '@/shared/types/domain';
import { cueForMessage, MIN_SOUND_GAP_MS, mentionsMe, soundForMessage } from './incoming';
import type { CueContext, IncomingContext } from './incoming';
import { DEFAULT_SOUND_PREFERENCES } from './preferences';
import type { SoundPreferences } from './preferences';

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

const away: IncomingContext = { myName: 'あなた', focused: false, sinceLastMs: Infinity };
const both: SoundPreferences = { ...DEFAULT_SOUND_PREFERENCES, message: 'pop', mention: 'bell' };

describe('mentionsMe', () => {
  it('本文の「@自分の名前」だけを見る（コードブロックの中・名前が空は数えない）', () => {
    expect(mentionsMe(message({ content: '＠あなた 確認お願いします' }), 'あなた')).toBe(true);
    expect(mentionsMe(message({ content: '```\n@あなた\n```' }), 'あなた')).toBe(false);
    expect(mentionsMe(message({ content: '@あなた' }), '')).toBe(false);
  });
});

describe('soundForMessage', () => {
  it('エージェントの返信はふつうの音、自分宛てはメンションの音', () => {
    expect(soundForMessage(message(), both, away)).toBe('pop');
    expect(soundForMessage(message({ content: '@あなた 見てください' }), both, away)).toBe('bell');
    expect(soundForMessage(message({ kind: 'autonomous' }), both, away)).toBe('pop');
  });

  it('既定では自分宛てだけ鳴る', () => {
    expect(soundForMessage(message(), DEFAULT_SOUND_PREFERENCES, away)).toBeNull();
    expect(soundForMessage(message({ content: '@あなた' }), DEFAULT_SOUND_PREFERENCES, away)).toBe('chime');
  });

  it('自分の発言・システムのお知らせ・途中経過・エラーは鳴らさない', () => {
    expect(soundForMessage(message({ authorId: 'me', content: '@あなた' }), both, away)).toBeNull();
    expect(soundForMessage(message({ authorId: 'system' }), both, away)).toBeNull();
    expect(soundForMessage(message({ kind: 'system' }), both, away)).toBeNull();
    expect(soundForMessage(message({ kind: 'progress' }), both, away)).toBeNull();
    expect(soundForMessage(message({ kind: 'error' }), both, away)).toBeNull();
  });

  it('見ているあいだは鳴らさない（「見ていないときだけ」を切れば鳴らす）', () => {
    const focused = { ...away, focused: true };
    expect(soundForMessage(message(), both, focused)).toBeNull();
    expect(soundForMessage(message(), { ...both, onlyWhenUnfocused: false }, focused)).toBe('pop');
  });

  it('自分宛ての音が「なし」ならふつうの音で、両方なし・音量 0 なら鳴らさない', () => {
    const mention = message({ content: '@あなた' });
    expect(soundForMessage(mention, { ...both, mention: 'off' }, away)).toBe('pop');
    expect(soundForMessage(mention, { ...both, mention: 'off', message: 'off' }, away)).toBeNull();
    expect(soundForMessage(mention, { ...both, volume: 0 }, away)).toBeNull();
  });

  it('ふつうの返信は続けて届いても間隔をあけて鳴らし、自分宛ては必ず鳴らす', () => {
    const soon = { ...away, sinceLastMs: MIN_SOUND_GAP_MS - 1 };
    expect(soundForMessage(message(), both, soon)).toBeNull();
    expect(soundForMessage(message(), both, { ...away, sinceLastMs: MIN_SOUND_GAP_MS })).toBe('pop');
    expect(soundForMessage(message({ content: '@あなた' }), both, soon)).toBe('bell');
  });
});

describe('cueForMessage（エージェントごとの音色）', () => {
  const known: CueContext = { ...away, hasMotif: true, quiet: false };
  const motif: SoundPreferences = { ...both, motif: true };
  const mention = message({ content: '@あなた 見てください' });

  it('音色がオフなら、設定で選んだ音のまま', () => {
    expect(cueForMessage(message(), both, known)).toEqual({ kind: 'voice', name: 'pop' });
    expect(cueForMessage(mention, both, known)).toEqual({ kind: 'voice', name: 'bell' });
    expect(cueForMessage(message(), DEFAULT_SOUND_PREFERENCES, known)).toBeNull();
  });

  it('音色がオンなら、ふつうの返信は発言者の音色で鳴らし、自分宛てはメンションの音のまま', () => {
    expect(cueForMessage(message(), motif, known)).toEqual({ kind: 'motif', ambient: false });
    expect(cueForMessage(message({ kind: 'autonomous' }), motif, known)).toEqual({ kind: 'motif', ambient: false });
    expect(cueForMessage(mention, motif, known)).toEqual({ kind: 'voice', name: 'bell' });
    // 自分宛ての音が「なし」なら、ふつうの返信として音色で鳴らす
    expect(cueForMessage(mention, { ...motif, mention: 'off' }, known)).toEqual({ kind: 'motif', ambient: false });
  });

  it('返信の音が「なし」なら、音色がオンでも鳴らさない', () => {
    expect(cueForMessage(message(), { ...motif, message: 'off' }, known)).toBeNull();
  });

  it('静寂のとき・発言者の音色が分からないときは、選んだ音で鳴らす', () => {
    expect(cueForMessage(message(), motif, { ...known, quiet: true })).toEqual({ kind: 'voice', name: 'pop' });
    expect(cueForMessage(message(), motif, { ...known, hasMotif: false })).toEqual({ kind: 'voice', name: 'pop' });
  });

  it('音色も、続けて届いたら間隔をあけ、見ているあいだは鳴らさない', () => {
    expect(cueForMessage(message(), motif, { ...known, sinceLastMs: MIN_SOUND_GAP_MS - 1 })).toBeNull();
    expect(cueForMessage(message(), motif, { ...known, focused: true })).toBeNull();
    const always = { ...motif, onlyWhenUnfocused: false };
    expect(cueForMessage(message(), always, { ...known, focused: true })).toEqual({ kind: 'motif', ambient: false });
  });

  it('自分の発言・システムのお知らせ・途中経過・エラーは、音色でも鳴らさない', () => {
    const all = { ...motif, ambient: true, onlyWhenUnfocused: false };
    const focused = { ...known, focused: true };
    expect(cueForMessage(message({ authorId: 'me' }), all, focused)).toBeNull();
    expect(cueForMessage(message({ authorId: 'system' }), all, focused)).toBeNull();
    expect(cueForMessage(message({ kind: 'progress' }), all, focused)).toBeNull();
    expect(cueForMessage(message({ kind: 'error' }), all, known)).toBeNull();
  });
});

describe('cueForMessage（アンビエント）', () => {
  const focused: CueContext = { ...away, focused: true, hasMotif: true, quiet: false };
  const unfocused: CueContext = { ...focused, focused: false };
  const ambient: SoundPreferences = { ...DEFAULT_SOUND_PREFERENCES, ambient: true };
  const mention = message({ content: '@あなた 見てください' });

  it('見ているあいだは、発言者の音色をごく小さく鳴らす（見ていないときはこれまでどおり）', () => {
    expect(cueForMessage(message(), ambient, focused)).toEqual({ kind: 'motif', ambient: true });
    expect(cueForMessage(mention, ambient, focused)).toEqual({ kind: 'motif', ambient: true });
    expect(cueForMessage(message(), ambient, unfocused)).toBeNull();
    expect(cueForMessage(mention, ambient, unfocused)).toEqual({ kind: 'voice', name: 'chime' });
    expect(cueForMessage(message(), DEFAULT_SOUND_PREFERENCES, focused)).toBeNull();
  });

  it('見ているあいだも鳴らす音を選んであれば、そちらを鳴らす（なければアンビエント）', () => {
    const always = { ...both, onlyWhenUnfocused: false, ambient: true };
    expect(cueForMessage(message(), always, focused)).toEqual({ kind: 'voice', name: 'pop' });
    expect(cueForMessage(message(), { ...always, motif: true }, focused)).toEqual({ kind: 'motif', ambient: false });
    expect(cueForMessage(message(), { ...always, message: 'off' }, focused)).toEqual({ kind: 'motif', ambient: true });
  });

  it('アンビエントも間隔をあける', () => {
    expect(cueForMessage(message(), ambient, { ...focused, sinceLastMs: MIN_SOUND_GAP_MS - 1 })).toBeNull();
    expect(cueForMessage(message(), ambient, { ...focused, sinceLastMs: MIN_SOUND_GAP_MS })).toEqual({
      kind: 'motif',
      ambient: true,
    });
  });

  it('静寂のとき・発言者の音色が分からないとき・音量 0 のときは鳴らさない', () => {
    expect(cueForMessage(message(), ambient, { ...focused, quiet: true })).toBeNull();
    expect(cueForMessage(message(), ambient, { ...focused, hasMotif: false })).toBeNull();
    expect(cueForMessage(message(), { ...ambient, volume: 0 }, focused)).toBeNull();
  });
});
