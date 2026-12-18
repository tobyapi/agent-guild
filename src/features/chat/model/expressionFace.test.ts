import { describe, expect, it } from 'vitest';
import { EXPRESSION_BADGE } from '@/shared/lib/emote';
import type { Message } from '@/shared/types/domain';
import { activityExpression, expressionFace, messageExpression } from './expressionFace';

const agent = { human: false, deleted: false };
const said = (content: string, kind: Message['kind'] = 'chat') => ({ content, kind });

describe('messageExpression（発言のまとまりの先頭の表情）', () => {
  it.each([
    ['joy', 'joy'],
    ['hesitate', 'confused'],
    ['sigh', 'confused'],
    ['eureka', 'eureka'],
    ['serious', 'focus'],
  ] as const)('気分 %s は表情 %s', (mood, slot) => {
    expect(messageExpression(said(`結果です。:emote[よし]{mood=${mood}}`), agent)).toBe(slot);
  });

  it('ささやき・気分なし・知らない気分・壊れた書き方は、通常の顔のまま', () => {
    for (const content of [
      ':emote[そっと]{mood=whisper}',
      'ふつうの返事',
      ':emote[おや]{mood=angry}',
      ':emote[書きかけ',
    ]) {
      expect(messageExpression(said(content), agent)).toBeNull();
    }
  });

  it('最初の、気分の分かる装飾で決める（コードの中は見ない）', () => {
    const content =
      '`:emote[例]{mood=joy}` と :emote[おや]{mood=angry} と :emote[なるほど]{mood=eureka} :emote[よし]{mood=joy}';
    expect(messageExpression(said(content), agent)).toBe('eureka');
  });

  it('人間・削除済み（不明）のエージェント・エラー発言では表情を変えない', () => {
    const content = ':emote[やった]{mood=joy}';
    expect(messageExpression(said(content), { human: true, deleted: false })).toBeNull();
    expect(messageExpression(said(content), { human: false, deleted: true })).toBeNull();
    expect(messageExpression(said(content, 'error'), agent)).toBeNull();
    expect(messageExpression(said(content, 'autonomous'), agent)).toBe('joy');
  });
});

describe('activityExpression（動作中の表情）', () => {
  it('考えているあいだは思案、道具で作業しているあいだは集中', () => {
    expect(activityExpression('考え中…')).toBe('thinking');
    expect(activityExpression('Web検索: Unity URP')).toBe('focus');
    expect(activityExpression('ページを読んでいます：https://example.com')).toBe('focus');
  });
});

describe('expressionFace（絵と印の選び方）', () => {
  const normal = '🦊';
  const image = 'data:image/png;base64,AAAA';

  it('表情の絵があれば、それを出して印は付けない', () => {
    expect(expressionFace(normal, 'joy', image, 'standard')).toEqual({ avatar: image, badge: null });
    expect(expressionFace(normal, 'eureka', image, 'rich')).toEqual({ avatar: image, badge: null });
  });

  it('絵がなければ、通常の顔に表情の印を重ねる', () => {
    expect(expressionFace(normal, 'thinking', undefined, 'standard')).toEqual({
      avatar: normal,
      badge: EXPRESSION_BADGE.thinking,
    });
    expect(expressionFace(normal, 'focus', undefined, 'rich').badge).toBe(EXPRESSION_BADGE.focus);
    // アバターとして表示できない絵（SVG など）も、ないものとして扱う
    const svg = 'data:image/svg+xml;utf8,%3Csvg%2F%3E';
    expect(expressionFace(normal, 'joy', svg, 'standard')).toEqual({ avatar: normal, badge: EXPRESSION_BADGE.joy });
  });

  it('表情なし・静寂では、絵があっても通常の顔のまま', () => {
    expect(expressionFace(normal, null, image, 'standard')).toEqual({ avatar: normal, badge: null });
    expect(expressionFace(normal, 'joy', image, 'quiet')).toEqual({ avatar: normal, badge: null });
    expect(expressionFace(normal, 'joy', undefined, 'quiet')).toEqual({ avatar: normal, badge: null });
  });
});
