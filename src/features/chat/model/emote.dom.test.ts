// @vitest-environment jsdom
// 画面と同じく DOM のある環境で、:emote が無害化のあとも正しい形で残ること・それ以外の印が外れることを確かめる。
import { describe, expect, it } from 'vitest';
import { EMOTE_MOODS } from '@/shared/lib/emote';
import { createMarkdownRenderer } from './markdown';
import { sanitizeHtml } from './sanitize';

const markdown = createMarkdownRenderer([]);
function body(content: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = sanitizeHtml(markdown(content));
  return host;
}
function clean(html: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = sanitizeHtml(html);
  return host;
}
const attributes = (element: Element | null | undefined) =>
  Object.fromEntries((element?.getAttributeNames() ?? []).map((name) => [name, element?.getAttribute(name)]));

describe(':emote の表示（DOM のある環境）', () => {
  it.each(EMOTE_MOODS)('気分 %s の span は、クラスと気分だけを持って残る', (mood) => {
    const host = body(`前 :emote[語句]{mood=${mood}} 後`);
    const span = host.querySelector('.emote');
    expect(span?.tagName).toBe('SPAN');
    expect(span?.textContent).toBe('語句');
    expect(attributes(span)).toEqual({ class: 'emote', 'data-emote-mood': mood });
    expect(host.textContent).toBe('前 語句 後\n');
  });

  it.each([
    ['知らない気分', ':emote[おや]{mood=angry} 続き', 'おや 続き'],
    ['{…} なし', ':emote[おや] 続き', 'おや 続き'],
    ['{…} の閉じ忘れ', ':emote[おや]{mood=joy 続き', 'おや 続き'],
    ['角括弧の閉じ忘れ', ':emote[書きかけ 続き', '書きかけ 続き'],
  ])('%s は、ふつうの文字として語句と続きだけが見える', (_name, source, shown) => {
    const host = body(source);
    expect(host.querySelector('.emote, [data-emote-mood]')).toBeNull();
    expect(host.textContent?.trim()).toBe(shown);
  });

  it('コードの中は装飾にしない', () => {
    const host = body('`:emote[例]{mood=joy}` と\n```\n:emote[例]{mood=joy}\n```');
    expect(host.querySelector('.emote')).toBeNull();
    expect(host.querySelector('code')?.textContent).toBe(':emote[例]{mood=joy}');
  });

  it('語句に書いた HTML は実行されず、文字として見える', () => {
    const host = body(':emote[<img src=x onerror=alert(1)><script>alert(1)</script>]{mood=joy}');
    expect(host.querySelector('img, script, [onerror]')).toBeNull();
    const span = host.querySelector('.emote');
    expect(span?.textContent).toBe('<img src=x onerror=alert(1)><script>alert(1)</script>');
    expect(span?.children).toHaveLength(0);
  });

  it('縦書きなどの組版（:::layout）の行の中でも読む', () => {
    const span = body(':::layout{vertical}\nあの :emote[……]{mood=hesitate}\n:::').querySelector('.typeLayout .emote');
    expect(attributes(span)).toEqual({ class: 'emote', 'data-emote-mood': 'hesitate' });
  });
});

describe('sanitizeHtml: :emote の印', () => {
  it('正しい組でも、ほかのクラス・style・余計な属性は外す', () => {
    const span = clean(
      '<span class="emote typeText big" data-emote-mood="joy" style="color:red" title="x" id="y" data-other="1" onclick="alert(1)">語句</span>',
    ).querySelector('span');
    expect(attributes(span)).toEqual({ class: 'emote', 'data-emote-mood': 'joy' });
    expect(span?.textContent).toBe('語句');
  });

  it.each([
    ['知らない気分', '<span class="emote" data-emote-mood="angry">語句</span>'],
    ['気分が空', '<span class="emote" data-emote-mood="">語句</span>'],
    ['気分なし', '<span class="emote">語句</span>'],
    ['クラスなし', '<span data-emote-mood="joy">語句</span>'],
    ['大文字の気分', '<span class="emote" data-emote-mood="JOY">語句</span>'],
    ['気分を2つ並べる', '<span class="emote" data-emote-mood="joy eureka">語句</span>'],
    ['span 以外の要素', '<div class="emote" data-emote-mood="joy">語句</div>'],
    ['リンク', '<a class="emote" data-emote-mood="joy" href="https://example.com">語句</a>'],
  ])('%s は、印を外してふつうの文字にする', (_name, html) => {
    const host = clean(html);
    expect(host.querySelector('.emote, [data-emote-mood]')).toBeNull();
    expect(host.textContent).toBe('語句');
  });

  it('印を外しても、ほかのクラスは残す', () => {
    const span = clean('<span class="mention emote" data-emote-mood="angry">語句</span>').querySelector('span');
    expect(attributes(span)).toEqual({ class: 'mention' });
  });
});
