import { describe, expect, it } from 'vitest';
import { activityPhase, firstEmoteMood, matchEmote, MOOD_EXPRESSION } from './emote';

describe(':emote の読み取り', () => {
  it('語句と気分を取り出す（引用符つきの値も可）', () => {
    expect(matchEmote(':emote[やった！]{mood=joy} 続き')).toEqual({
      raw: ':emote[やった！]{mood=joy}',
      text: 'やった！',
      mood: 'joy',
    });
    expect(matchEmote(':emote[……そっか]{ mood = "sigh" }')?.mood).toBe('sigh');
  });

  it('知らない気分・余計な指定・指定なしは、語句だけを残す', () => {
    expect(matchEmote(':emote[おや]{mood=angry}')).toEqual({
      raw: ':emote[おや]{mood=angry}',
      text: 'おや',
      mood: null,
    });
    expect(matchEmote(':emote[おや]{mood=joy size=2}')?.mood).toBeNull();
    expect(matchEmote(':emote[おや]')).toEqual({ raw: ':emote[おや]', text: 'おや', mood: null });
  });

  it('閉じ忘れても記号を残さず、続きの文章は消さない', () => {
    expect(matchEmote(':emote[おや]{mood=joy です。')).toEqual({
      raw: ':emote[おや]{mood=joy',
      text: 'おや',
      mood: null,
    });
    expect(matchEmote(':emote[書きかけ\n次の行')).toEqual({ raw: ':emote[書きかけ', text: '書きかけ', mood: null });
  });

  it('先頭が :emote でなければ対象外', () => {
    expect(matchEmote('文中の :emote[x]{mood=joy}')).toBeNull();
    expect(matchEmote(':emoteではない')).toBeNull();
    expect(matchEmote(':emote[]{mood=joy}')).toBeNull();
  });
});

describe('気分と動作に合う表情', () => {
  it('本文の最初の、気分の分かる :emote を使う（コードの中は見ない）', () => {
    expect(firstEmoteMood('結果です。:emote[なるほど]{mood=eureka} それと :emote[ふう]{mood=sigh}')).toBe('eureka');
    expect(firstEmoteMood('`:emote[例]{mood=joy}` と書きます。:emote[はい]{mood=serious}')).toBe('serious');
    expect(firstEmoteMood('```\n:emote[例]{mood=joy}\n```')).toBeNull();
    expect(firstEmoteMood(':emote[おや]{mood=angry} :emote[よし]{mood=joy}')).toBe('joy');
    expect(firstEmoteMood('ふつうの文')).toBeNull();
  });

  it('ささやきは通常の顔のまま、ためらいとため息は困惑の顔', () => {
    expect(MOOD_EXPRESSION.whisper).toBeNull();
    expect(MOOD_EXPRESSION.hesitate).toBe('confused');
    expect(MOOD_EXPRESSION.sigh).toBe('confused');
  });

  it('見出しのある動作は作業、ほかは思案', () => {
    expect(activityPhase('考え中…')).toBe('thinking');
    expect(activityPhase('Web検索: Unity URP')).toBe('working');
    expect(activityPhase('ファイルを読んでいます：report.md')).toBe('working');
  });
});
