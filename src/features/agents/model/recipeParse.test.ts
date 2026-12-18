// 人格レシピの読み取り: 形式の文字列は厳しく、知らないキーには寛容に。読めない理由は種類と項目で返す
import { describe, expect, it } from 'vitest';
import { defaultPersona } from '@/shared/lib/persona';
import { RECIPE_FORMAT, RECIPE_MAX_BYTES } from './recipe';
import { parseRecipe, type RecipeParse } from './recipeParse';

const minimal = {
  format: RECIPE_FORMAT,
  name: 'ルナ',
  color: '#7ca2f6',
  frame: '',
  role: '',
  expertise: '',
  personality: '',
  tone: '',
  voice: { styles: [] },
  persona: {},
};

const parse = (value: unknown): RecipeParse => parseRecipe(JSON.stringify(value));
const fieldsOf = (result: RecipeParse): string[] =>
  !result.ok && result.problem.kind === 'invalid' ? result.problem.fields : [];

describe('parseRecipe', () => {
  it('欠けた人格の項目は既定値で読み、知らないキーは無視する', () => {
    const result = parse({ ...minimal, backend: 'codex', future: { anything: true } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.recipe.persona).toEqual(defaultPersona());
    expect(result.recipe).not.toHaveProperty('backend');
    expect(result.recipe).not.toHaveProperty('avatar');
  });

  it('前後の空白を除き、先頭の BOM を読み飛ばす', () => {
    const result = parseRecipe(`\uFEFF${JSON.stringify({ ...minimal, name: ' ルナ ', avatar: ' 🌙 ' })}`);
    expect(result.ok && result.recipe.name).toBe('ルナ');
    expect(result.ok && result.recipe.avatar).toBe('🌙');
  });

  it('JSON でなければ notJson、形式の文字列が違えば wrongFormat', () => {
    expect(parseRecipe('{ "format": ')).toEqual({ ok: false, problem: { kind: 'notJson' } });
    expect(parse({ ...minimal, format: 'agent-guild.persona.v2' })).toEqual({
      ok: false,
      problem: { kind: 'wrongFormat' },
    });
    expect(parse([minimal])).toEqual({ ok: false, problem: { kind: 'wrongFormat' } });
  });

  it('256 KiB を超えるファイルは読まない', () => {
    const huge = JSON.stringify({ ...minimal, personality: 'あ'.repeat(RECIPE_MAX_BYTES / 3 + 1) });
    expect(parseRecipe(huge)).toEqual({ ok: false, problem: { kind: 'tooLarge' } });
  });

  it('値の正しくない項目を、道筋で返す', () => {
    const result = parse({
      ...minimal,
      name: 'あ'.repeat(33),
      avatar: 'data:image/png;base64,AAAAAAAAAAAAAAAAAAAAAAAA',
      color: 'red',
      frame: 'other:x',
      voice: { styles: [1] },
      persona: { axes: { boldness: 'high' }, intensity: 'loud', address: { user: 3 } },
    });
    expect(fieldsOf(result)).toEqual([
      'name',
      'avatar',
      'color',
      'frame',
      'voice',
      'persona.axes.boldness',
      'persona.address.user',
      'persona.intensity',
    ]);
  });

  it('必須の文字列の項目がなければ問題にする', () => {
    const withoutRole: Record<string, unknown> = { ...minimal };
    delete withoutRole.role;
    expect(fieldsOf(parse(withoutRole))).toEqual(['role']);
  });

  it('思考コンパスは範囲に収め、文体は知らない ID を捨てて読む', () => {
    const result = parse({
      ...minimal,
      voice: { styles: ['no-such-style'] },
      persona: { axes: { boldness: 9, empathy: -9, divergence: 1 }, modulation: 'always' },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.recipe.persona.axes).toEqual({ boldness: 2, empathy: -2, divergence: 1 });
    expect(result.recipe.persona.modulation).toBe('always');
    expect(result.recipe.voice.styles).toEqual([]);
  });
});
