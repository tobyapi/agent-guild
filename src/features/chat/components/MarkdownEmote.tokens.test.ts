// :emote の色が、どのテーマでも AA を満たす文字色だけを指すこと（docs/ui-design.md §3.2）と、
// 気分を色だけで見分けないこと・動きの終わりが素の姿であることを、CSS の文面から確かめる。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EMOTE_MOODS } from '@/shared/lib/emote';

const tokens = readFileSync('src/shared/ui/theme/tokens-emote.css', 'utf8');
const styles = readFileSync('src/features/chat/components/MarkdownEmote.module.css', 'utf8');
/** 両テーマ・すべての面で対比を確かめてある文字色 */
const VERIFIED_TEXT = ['--text-primary', '--text-secondary', '--text-muted', '--text-link', '--accent-text'];

const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const declarations = (css: string) =>
  [...withoutComments(css).matchAll(/([\w-]+)\s*:\s*([^;{}]+);/g)].map(([, name, value]) => ({
    name: name!,
    value: value!.trim(),
  }));
/** セレクタ（キーフレームの中は除く）→ 宣言の並び */
const rules = (css: string) =>
  [...withoutComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
    selector: selector!.trim(),
    body: body!,
  }));
const moodRule = (mood: string) =>
  rules(styles).find((rule) => rule.selector === `.emotes :global(.emote[data-emote-mood='${mood}'])`);

describe('tokens-emote.css', () => {
  it('気分ごとに1つずつ、確かめてある文字色のトークンだけを指す（生の色を置かない）', () => {
    const found = declarations(tokens);
    expect(found.map((item) => item.name).sort()).toEqual(EMOTE_MOODS.map((mood) => `--emote-${mood}`).sort());
    for (const { name, value } of found) {
      const target = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
      expect(VERIFIED_TEXT, `${name}: ${value}`).toContain(target);
    }
    expect(withoutComments(tokens)).not.toMatch(/#[\da-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(|color-mix\(/i);
  });

  it('テーマのトークンから読み込まれている', () => {
    expect(readFileSync('src/shared/ui/theme/tokens.css', 'utf8')).toContain("@import './tokens-emote.css';");
  });
});

describe('MarkdownEmote.module.css', () => {
  it.each(EMOTE_MOODS)('気分 %s は自分の色のトークンを使い、色以外（太さ・大きさ・字間）でも見分ける', (mood) => {
    const body = moodRule(mood)?.body ?? '';
    expect(body).toContain(`color: var(--emote-${mood});`);
    expect(body).toMatch(/font-weight:|font-size:|letter-spacing:|font-style:/);
  });

  it('文字色は気分のトークンか、静寂の「親と同じ」だけ', () => {
    const colors = declarations(styles).filter((item) => item.name === 'color');
    expect(colors.length).toBeGreaterThan(0);
    for (const { value } of colors) expect(value).toMatch(/^(var\(--emote-[a-z]+\)|inherit)$/);
  });

  it('静寂では色・大きさ・動きを外し、ふつうの文字と同じ見た目にする', () => {
    const quiet = rules(styles).find((rule) => rule.selector.startsWith("[data-expressiveness='quiet']"));
    for (const reset of ['color: inherit;', 'font-size: inherit;', 'font-weight: inherit;', 'animation: none;'])
      expect(quiet?.body).toContain(reset);
  });

  it('動きは届いたばかりの発言だけ。どのキーフレームも終わりを書かない（終わりの姿 = 素の姿）', () => {
    for (const rule of rules(styles).filter((item) => /animation(-name)?:/.test(item.body))) {
      if (/animation:\s*none/.test(rule.body)) continue;
      expect(rule.selector).toContain('[data-live]');
    }
    const keyframes = [...withoutComments(styles).matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];
    expect(keyframes.map(([, name]) => name)).toEqual([
      'emote-whisper',
      'emote-joy',
      'emote-hesitate',
      'emote-sigh',
      'emote-eureka',
    ]);
    for (const [, , body] of keyframes) expect(body).not.toMatch(/(^|[\s}])(to|100%)\s*\{/);
  });
});
