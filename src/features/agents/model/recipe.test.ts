// 人格レシピ: 見た目と人格だけを書き出し、読み込んだレシピを下書きに当てはめる。複製の名前は規則に収める
import { describe, expect, it } from 'vitest';
import { defaultPersona } from '@/shared/lib/persona';
import { newDraft, type AgentDraft } from './draft';
import { BACKENDS, TEMPLATES } from './fixtures.test-support';
import { applyRecipe, recipeFileName, recipeFromDraft, RECIPE_FORMAT, serializeRecipe } from './recipe';
import { copyName } from './recipeCopy';
import { parseRecipe } from './recipeParse';

function draft(overrides: Partial<AgentDraft> = {}): AgentDraft {
  return {
    ...newDraft(TEMPLATES[0], BACKENDS, 0),
    name: ' ルナ ',
    avatar: '🌙',
    color: '#7ca2f6',
    frame: 'builtin:oak',
    role: ' 調べもの ',
    expertise: '設計',
    personality: '好奇心旺盛',
    tone: 'フランクな丁寧語',
    persona: {
      ...defaultPersona(),
      axes: { boldness: 2, empathy: -1, divergence: 0 },
      address: { firstPerson: 'ボク', user: 'マスター', peers: '〜先輩', catchphrase: '〜なのだ' },
      intensity: 'rich',
    },
    ...overrides,
  };
}

describe('recipeFromDraft', () => {
  it('見た目と人格だけを、前後の空白を除いて入れる（AI・権限・タグ・振る舞いは入れない）', () => {
    const recipe = recipeFromDraft(draft());
    expect(recipe).toMatchObject({
      format: RECIPE_FORMAT,
      name: 'ルナ',
      avatar: '🌙',
      color: '#7ca2f6',
      frame: 'builtin:oak',
      role: '調べもの',
      expertise: '設計',
    });
    expect(Object.keys(recipe)).not.toEqual(expect.arrayContaining(['backend']));
    for (const key of ['backend', 'model', 'permissions', 'tags', 'unmentioned', 'autonomyEnabled']) {
      expect(recipe, key).not.toHaveProperty(key);
    }
  });

  it('画像のアバターと空のアバターは入れない', () => {
    expect(recipeFromDraft(draft({ avatar: 'data:image/png;base64,AAAA' }))).not.toHaveProperty('avatar');
    expect(recipeFromDraft(draft({ avatar: '  ' }))).not.toHaveProperty('avatar');
  });

  it('書き出した文字列は、そのまま読み込める', () => {
    const recipe = recipeFromDraft(draft());
    const text = serializeRecipe(recipe);
    expect(text.endsWith('\n')).toBe(true);
    expect(parseRecipe(text)).toEqual({ ok: true, recipe });
  });
});

describe('recipeFileName', () => {
  it('ファイル名に使えない字を _ にし、空なら persona にする', () => {
    expect(recipeFileName('ルナ')).toBe('ルナ.guild-persona.json');
    expect(recipeFileName('a/b:c*?')).toBe('a_b_c__.guild-persona.json');
    expect(recipeFileName('  ')).toBe('persona.guild-persona.json');
    expect(recipeFileName('..')).toBe('persona.guild-persona.json');
  });
});

describe('applyRecipe', () => {
  const recipe = recipeFromDraft(draft({ frame: 'custom:far-away' }));

  it('名前は下書きが空のときだけ入れ、ほかの項目は置き換える', () => {
    const blank = draft({ name: '', avatar: '🙂', frame: '', tone: '', persona: defaultPersona() });
    const applied = applyRecipe(blank, recipe, { frames: ['builtin:oak'] });
    expect(applied.name).toBe('ルナ');
    expect(applied.avatar).toBe('🌙');
    expect(applied.tone).toBe('フランクな丁寧語');
    expect(applied.persona).toEqual(recipe.persona);
    expect(applied.persona).not.toBe(recipe.persona);
    expect(applyRecipe(draft({ name: 'ソラ' }), recipe, { frames: [] }).name).toBe('ソラ');
  });

  it('知らない枠は枠なしにし、枠の一覧を渡さなければそのまま使う', () => {
    expect(applyRecipe(draft(), recipe, { frames: ['builtin:oak'] }).frame).toBe('');
    expect(applyRecipe(draft(), recipe).frame).toBe('custom:far-away');
  });

  it('アバターのないレシピは、下書きのアバターを変えない', () => {
    const noAvatar = recipeFromDraft(draft({ avatar: 'data:image/png;base64,AAAA' }));
    expect(applyRecipe(draft({ avatar: '🦊' }), noAvatar).avatar).toBe('🦊');
  });

  it('AI・権限・タグ・振る舞いは下書きのまま', () => {
    const base = draft({ name: '', backend: 'codex', tags: ['レビュアー'], consultable: true });
    const applied = applyRecipe(base, recipe);
    expect(applied).toMatchObject({ backend: 'codex', tags: ['レビュアー'], consultable: true });
    expect(applied.permissions).toBe(base.permissions);
  });
});

describe('copyName', () => {
  const patterns = { first: '{name}のコピー', numbered: '{name}のコピー{n}' };

  it('使われていない最初の名前にする', () => {
    expect(copyName('ルナ', ['ルナ'], patterns)).toBe('ルナのコピー');
    expect(copyName('ルナ', ['ルナ', 'ルナのコピー', 'ルナのコピー2'], patterns)).toBe('ルナのコピー3');
  });

  it('空白や @ を除き、32文字に収まるよう元の名前の側を切る', () => {
    expect(copyName('ルナ @ 2', [], patterns)).toBe('ルナ2のコピー');
    const long = 'あ'.repeat(32);
    const copied = copyName(long, [], patterns);
    expect(Array.from(copied)).toHaveLength(32);
    expect(copied.endsWith('のコピー')).toBe(true);
    expect(copyName('Luna', [], { first: '{name} copy', numbered: '{name} copy {n}' })).toBe('Lunacopy');
  });

  it('元の名前が空なら空のまま（名前は利用者に入れてもらう）', () => {
    expect(copyName('  ', [], patterns)).toBe('');
  });
});
