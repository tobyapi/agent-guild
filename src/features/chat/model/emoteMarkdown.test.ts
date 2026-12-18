import { describe, expect, it } from 'vitest';
import { EMOTE_MOODS } from '@/shared/lib/emote';
import { readEmote } from './emoteMarkdown';
import { createMarkdownRenderer } from './markdown';

const render = createMarkdownRenderer([{ id: 'hal', name: 'ハル', kind: 'agent', accent: null }]);
/** 1段落の中身（前後の <p> と改行を外す） */
const inline = (source: string) => render(source).replace(/^<p>|<\/p>\n?$/g, '');

describe(':emote を本文の HTML にする', () => {
  it.each(EMOTE_MOODS)('気分 %s は、印を付けた span にする', (mood) => {
    expect(inline(`:emote[やった]{mood=${mood}}`)).toBe(`<span class="emote" data-emote-mood="${mood}">やった</span>`);
  });

  it('文の途中でも読み、前後の文章と Markdown はそのまま残す', () => {
    expect(inline('結果です。:emote[なるほど]{ mood = "eureka" } **次**へ。')).toBe(
      '結果です。<span class="emote" data-emote-mood="eureka">なるほど</span> <strong>次</strong>へ。',
    );
    expect(inline('**:emote[よし]{mood=serious}**')).toBe(
      '<strong><span class="emote" data-emote-mood="serious">よし</span></strong>',
    );
  });

  it('1つの発言に2か所あっても、それぞれを読む', () => {
    const html = inline(':emote[おお]{mood=joy} と :emote[ふう]{mood=sigh}');
    expect(html.match(/class="emote"/g)).toHaveLength(2);
    expect(html).toContain('data-emote-mood="sigh">ふう</span>');
  });

  it('語句の中の Markdown とメンションは解釈せず、文字のまま出す', () => {
    expect(inline(':emote[**やった** @ハル]{mood=joy}')).toBe(
      '<span class="emote" data-emote-mood="joy">**やった** @ハル</span>',
    );
  });
});

describe(':emote の壊れた書き方', () => {
  const broken: [name: string, source: string, shown: string][] = [
    ['知らない気分', ':emote[おや]{mood=angry} 続き', 'おや 続き'],
    ['余計な指定', ':emote[おや]{mood=joy size=2} 続き', 'おや 続き'],
    ['指定が空', ':emote[おや]{} 続き', 'おや 続き'],
    ['気分のない指定', ':emote[おや]{color=red} 続き', 'おや 続き'],
    ['{…} なし', ':emote[おや] 続き', 'おや 続き'],
    ['{…} の閉じ忘れ', ':emote[おや]{mood=joy 続き', 'おや 続き'],
    ['{ だけ', ':emote[おや]{続き', 'おや続き'],
    ['角括弧の閉じ忘れ', ':emote[書きかけ 続き', '書きかけ 続き'],
    ['開いただけ', '前 :emote[', '前 '],
    ['空の語句', '前 :emote[]{mood=joy} 続き', '前  続き'],
    ['語句の中の角括弧', ':emote[やった[笑]]{mood=joy} 続き', 'やった[笑] 続き'],
    ['長すぎる語句', `:emote[${'あ'.repeat(130)}]{mood=joy} 続き`, `${'あ'.repeat(130)} 続き`],
    ['長すぎる書きかけ', `:emote[${'あ'.repeat(130)} 続き`, `${'あ'.repeat(130)} 続き`],
  ];

  it.each(broken)('%s は、記号を見せず語句と続きの文章だけを出す', (_name, source, shown) => {
    const html = inline(source);
    expect(html).toBe(shown);
    expect(html).not.toMatch(/:emote|\{|mood=|class="emote"/);
  });

  it('書きかけは行末までを語句とし、次の行は消さない', () => {
    expect(inline(':emote[書きかけ\n次の行')).toBe('書きかけ<br>次の行');
  });

  it('壊れた装飾のあとの正しい装飾は読む', () => {
    expect(inline(':emote[おや]{mood=angry} :emote[よし]{mood=joy}')).toBe(
      'おや <span class="emote" data-emote-mood="joy">よし</span>',
    );
  });
});

describe(':emote とコード・HTML', () => {
  it('コードの中は装飾にせず、書いたまま見せる', () => {
    const span = render('書き方は `:emote[例]{mood=joy}` です');
    expect(span).toContain('<code>:emote[例]{mood=joy}</code>');
    expect(span).not.toContain('class="emote"');
    const block = render('```\n:emote[例]{mood=joy}\n```');
    expect(block).toContain(':emote[例]{mood=joy}');
    expect(block).not.toContain('class="emote"');
  });

  it('語句の HTML はエスケープし、気分の値で属性を抜け出せない', () => {
    expect(inline(':emote[<img src=x onerror=alert(1)>]{mood=joy}')).toBe(
      '<span class="emote" data-emote-mood="joy">&lt;img src=x onerror=alert(1)&gt;</span>',
    );
    expect(inline(':emote["><script>alert(1)</script>]{mood=joy}')).not.toContain('<script');
    const escaped = inline(':emote[x]{mood=joy" onmouseover="alert(1)}');
    expect(escaped).toBe('x');
  });
});

describe('readEmote', () => {
  it('先頭が :emote でなければ読まない', () => {
    expect(readEmote('文中の :emote[x]{mood=joy}')).toBeNull();
    expect(readEmote(':emoteではない')).toBeNull();
  });

  it('正しい書き方は、共通の読み取りと同じ結果を返す', () => {
    expect(readEmote(':emote[やった！]{mood=joy} 続き')).toEqual({
      raw: ':emote[やった！]{mood=joy}',
      text: 'やった！',
      mood: 'joy',
    });
  });

  it('語句が角括弧で終わるだけの書きかけは、共通の読み取りのまま（最初の閉じ括弧まで）', () => {
    expect(readEmote(':emote[a[b]')).toEqual({ raw: ':emote[a[b]', text: 'a[b', mood: null });
  });
});
