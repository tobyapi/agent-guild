import { afterEach, describe, expect, it } from 'vitest';
import { HUMAN_ID, SYSTEM_ID } from '@/shared/types/domain';
import type { Message } from '@/shared/types/domain';
import { afterglowExpression, forgetSpeeches, noteSpeech, speechExpression } from './spotlightSpeech';

const message = (overrides: Partial<Message> = {}): Message => ({
  id: 'm1',
  seq: 1,
  channelId: 'here',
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

afterEach(() => {
  forgetSpeeches();
});

describe('speechExpression', () => {
  it('気持ちの装飾がなければ喜び、あればその気分の表情（ささやきは通常の顔）', () => {
    expect(speechExpression(message())).toBe('joy');
    expect(speechExpression(message({ content: ':emote[直りました]{mood=eureka} 原因は設定でした' }))).toBe('eureka');
    expect(speechExpression(message({ content: ':emote[うーん]{mood=hesitate} 迷っています' }))).toBe('confused');
    expect(speechExpression(message({ content: ':emote[こっそり]{mood=whisper}' }))).toBeNull();
  });

  it('エラーは通常の顔のまま（失敗を表情で飾らない）', () => {
    expect(speechExpression(message({ kind: 'error', content: ':emote[やった]{mood=joy}' }))).toBeNull();
  });
});

describe('afterglowExpression', () => {
  it('動きはじめてから、そのチャンネルで発言していれば、その発言の表情', () => {
    noteSpeech(message({ content: ':emote[できた]{mood=eureka}' }), 2000);
    expect(afterglowExpression('hal', 'here', 1000)).toBe('eureka');
    expect(afterglowExpression('hal', 'here', 2000)).toBe('eureka');
  });

  it('動きはじめる前の発言・ほかのチャンネルの発言・発言なしは、通常の顔', () => {
    noteSpeech(message(), 500);
    expect(afterglowExpression('hal', 'here', 1000)).toBeNull();
    expect(afterglowExpression('hal', 'elsewhere', 0)).toBeNull();
    expect(afterglowExpression('gear', 'here', 0)).toBeNull();
  });

  it('人間・システムの発言、途中経過・お知らせは覚えず、エージェントのいちばん新しい発言で上書きする', () => {
    noteSpeech(message({ authorId: HUMAN_ID }), 1);
    noteSpeech(message({ authorId: SYSTEM_ID, kind: 'system' }), 1);
    expect(afterglowExpression(HUMAN_ID, 'here', 0)).toBeNull();
    expect(afterglowExpression(SYSTEM_ID, 'here', 0)).toBeNull();

    noteSpeech(message({ content: ':emote[できた]{mood=eureka}' }), 1);
    noteSpeech(message({ kind: 'progress', content: '途中です' }), 2);
    noteSpeech(message({ kind: 'system', content: 'お知らせ' }), 3);
    expect(afterglowExpression('hal', 'here', 0)).toBe('eureka');
    noteSpeech(message({ kind: 'error', content: '実行できませんでした' }), 4);
    expect(afterglowExpression('hal', 'here', 0)).toBeNull();
  });
});
