import { PERSONA_INSTRUCTIONS_MAX } from '@/shared/lib/persona';
import type { BackendInfo } from '@/shared/types/domain';
import { describe, expect, it } from 'vitest';
import { newDraft } from './draft';
import type { AgentDraft } from './draft';
import { allCapabilities, BACKENDS, TEMPLATES } from './fixtures.test-support';
import { agentErrorField, draftToInput, validateAgentDraft } from './validation';

const ctx = { backends: BACKENDS, takenNames: ['ハル', 'あなた'] };
const draft = (overrides: Partial<AgentDraft>): AgentDraft => ({
  ...newDraft(TEMPLATES[0], BACKENDS, 0),
  name: 'ミライ',
  backend: 'claude',
  ...overrides,
});

describe('validateAgentDraft', () => {
  it('問題がなければ AgentInput にする（前後の空白を除く。タグは画面で変えないので、いまの規則に合わなくてもそのまま渡す）', () => {
    const tags = ['作業者', '#古い 規則のタグ', ...Array.from({ length: 9 }, (_, i) => `t${i}`)];
    const result = validateAgentDraft(draft({ name: ' ミライ ', role: ' 調査 ', tags }), ctx);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.input).toMatchObject({
        name: 'ミライ',
        role: '調査',
        autonomyIntervalMin: 60,
        unmentioned: 'answer',
      });
      expect(result.input.tags).toEqual(tags);
    }
  });

  it('推論の深さは backendOptions の effort にし、モデルで選べなければ指摘する', () => {
    const chosen = validateAgentDraft(draft({ model: 'sonnet', effort: 'max' }), ctx);
    expect(chosen.ok && chosen.input.backendOptions).toEqual({ effort: 'max' });
    expect(validateAgentDraft(draft({ effort: '' }), ctx)).toMatchObject({ ok: true, input: { backendOptions: {} } });
    const unsupported = validateAgentDraft(draft({ model: 'haiku', effort: 'max' }), ctx);
    expect(!unsupported.ok && unsupported.errors.effort).toBe('「Haiku」では推論の深さを選べません');
  });

  it('得意分野・相談相手・自発活動は誰でも持てる', () => {
    const result = validateAgentDraft(draft({ expertise: ' 設計 ', autonomyEnabled: true, consultable: true }), ctx);
    expect(result.ok && result.input).toMatchObject({ expertise: '設計', autonomyEnabled: true, consultable: true });
  });

  it('名前の重複・間隔の下限を項目ごとに指摘する', () => {
    const result = validateAgentDraft(draft({ name: 'はる', autonomyIntervalMin: '3' }), {
      ...ctx,
      takenNames: ['はる'],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toEqual({
        name: 'その名前はすでに使われています',
        autonomyIntervalMin: '5 分以上にしてください',
      });
    }
  });

  it('固有設定の型の誤りは optionErrors に出す', () => {
    const result = validateAgentDraft(draft({ backend: 'claude', optionValues: { maxTurns: 'abc' } }), ctx);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.optionErrors).toEqual({ maxTurns: '数値を入力してください' });
  });

  it('個別の権限をそのまま保存する', () => {
    const permissions = { ...allCapabilities, runCommands: false, writeAnywhere: false };
    const result = validateAgentDraft(draft({ backend: 'codex', permissions }), ctx);
    expect(result.ok).toBe(true);
    expect(result.ok && result.input.permissions).toEqual(permissions);
    expect(validateAgentDraft(draft({ backend: 'codex', permissions: allCapabilities }), ctx).ok).toBe(true);
    const expert = newDraft(
      TEMPLATES.find((template) => template.id === 'expert'),
      BACKENDS,
      0,
    );
    expect(validateAgentDraft({ ...expert, name: 'ミライ', backend: 'codex' }, ctx).ok).toBe(true);
  });

  it('バックエンドの一覧が届いていなければ保存されていた固有設定を保つ', () => {
    const result = validateAgentDraft(draft({ backend: 'gemini', storedOptions: { a: 1 } }), ctx);
    expect(result.ok && result.input.backendOptions).toEqual({ a: 1 });
  });
});

describe('4層ペルソナの検証と変換', () => {
  const persona = draft({}).persona;

  it('個別の仕事ルールが上限を超えたら persona の項目で知らせ、保存を止める', () => {
    const long = { ...persona, instructions: 'あ'.repeat(PERSONA_INSTRUCTIONS_MAX + 1) };
    expect(validateAgentDraft(draft({ persona: long }), ctx)).toMatchObject({
      ok: false,
      errors: { persona: '個別の仕事ルールは 4000 文字以内にしてください' },
    });
    const fits = { ...persona, instructions: `  ${'あ'.repeat(PERSONA_INSTRUCTIONS_MAX)}\n` };
    const result = validateAgentDraft(draft({ persona: fits }), ctx);
    expect(result.ok && result.input.persona.instructions).toHaveLength(PERSONA_INSTRUCTIONS_MAX);
  });

  it('保存する人格は範囲に収め、呼称の空白を整える', () => {
    const edited = {
      ...persona,
      axes: { boldness: 9, empathy: -1, divergence: 0 },
      address: { ...persona.address, firstPerson: '  ボク  ', catchphrase: '〜 なの  です' },
    };
    const result = validateAgentDraft(draft({ persona: edited, autonomyMode: 'consolidate' }), ctx);
    expect(result.ok && result.input).toMatchObject({
      autonomyMode: 'consolidate',
      persona: {
        axes: { boldness: 2, empathy: -1, divergence: 0 },
        address: { firstPerson: 'ボク', catchphrase: '〜 なの です' },
      },
    });
  });

  it('draftToInput は検証を通らない入力でも保存と同じ変換をする', () => {
    const valid = draft({ name: ' ミライ ', optionValues: { maxTurns: '12' } });
    const result = validateAgentDraft(valid, ctx);
    expect(result.ok && result.input).toEqual(draftToInput(valid, ctx.backends));
    const long = { ...persona, instructions: 'あ'.repeat(PERSONA_INSTRUCTIONS_MAX + 1) };
    const invalid = draft({ name: '', persona: long, optionValues: { maxTurns: 'abc' }, autonomyIntervalMin: 'x' });
    expect(validateAgentDraft(invalid, ctx).ok).toBe(false);
    const input = draftToInput(invalid, ctx.backends);
    expect(input).toMatchObject({ name: '', backendOptions: {}, autonomyIntervalMin: 60 });
    // 長すぎる仕事ルールは切らずに渡す（量る側が上限までを数える）
    expect(input.persona.instructions).toHaveLength(PERSONA_INSTRUCTIONS_MAX + 1);
    expect(draftToInput(draft({ backend: 'gemini', storedOptions: { a: 1 } }), ctx.backends).backendOptions).toEqual({
      a: 1,
    });
  });
});

describe('agentErrorField', () => {
  it('保存のエラーの field（CommandError.field）からどの入力のことかを決める', () => {
    expect(agentErrorField('validation', 'name')).toBe('name');
    // タグの欄はないので、作成で断られたらダイアログの先頭の帯に出す
    expect(agentErrorField('validation', 'tags')).toBeNull();
    expect(agentErrorField('validation', 'permissions')).toBe('permissions');
    expect(agentErrorField('validation', 'persona')).toBe('persona');
    expect(agentErrorField('validation', 'backendOptions')).toBeNull();
    expect(agentErrorField('validation', null)).toBeNull();
    expect(agentErrorField('conflict', 'name')).toBeNull();
  });
});

it('道具の利用を切り替えるバックエンドでも権限は設定のまま保存し、道具は明示有効化した対応モデルだけで使う', () => {
  const info: BackendInfo = {
    ...(BACKENDS[0] as BackendInfo),
    id: 'ollama',
    toolsOption: 'enableTools',
    capabilities: allCapabilities,
    models: [{ id: 'small', label: 'small', description: '', efforts: [], defaultEffort: null, tools: true }],
    defaultModel: 'small',
    options: [{ key: 'enableTools', label: 'tools', description: '', type: 'boolean', choices: [], default: false }],
  };
  const local = { ...ctx, backends: [info] };
  const old = validateAgentDraft(draft({ backend: 'ollama', model: 'small', optionValues: {} }), local);
  // 道具を有効にしていなくても、保存する設定は変わらない
  expect(old.ok && old.input.permissions).toEqual(draft({}).permissions);
  expect(old.ok && old.input.backendOptions.enableTools).toBeUndefined();
  const enabled = validateAgentDraft(
    draft({ backend: 'ollama', model: 'small', optionValues: { enableTools: true } }),
    local,
  );
  expect(enabled.ok && enabled.input.permissions).toEqual(draft({}).permissions);
  expect(enabled.ok && enabled.input.backendOptions.enableTools).toBe(true);
  const unsupported = validateAgentDraft(
    draft({ backend: 'ollama', model: 'unknown', optionValues: { enableTools: true } }),
    local,
  );
  expect(unsupported).toMatchObject({ ok: false, errors: { permissions: '道具に対応したモデルを選んでください' } });
});
