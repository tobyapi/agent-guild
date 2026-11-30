import { describe, expect, it } from 'vitest';
import type { BackendInfo, ModelSpec } from '@/shared/types/domain';
import {
  accessProgramChoices,
  accessProgramFrom,
  checkAccessProgram,
  checkEffort,
  effortFrom,
  fixedAccessProgram,
  modelSpecOf,
  withAccessProgram,
  withEffort,
} from './models';

const model = (id: string, efforts: string[]): ModelSpec => ({
  id,
  label: `${id}の名前`,
  description: '',
  efforts,
  defaultEffort: null,
});

const backend: BackendInfo = {
  id: 'claude',
  label: 'Claude',
  models: [model('opus', ['low', 'max']), model('haiku', [])],
  defaultModel: 'opus',
  capabilities: {
    webSearch: true,
    webFetch: true,
    readFiles: true,
    readAnywhere: false,
    writeFiles: true,
    writeAnywhere: true,
    runCommands: true,
    skills: true,
  },
  status: 'ready',
  statusMessage: '',
  options: [],
  permissionRules: [],
  leakRisks: [],
  unrestricted: [],
  midRunPost: 'tool',

  toolsOption: null,
  local: false,
  frameGeneration: false,
  setup: { install: null, start: null, login: null, apiKey: null },
};

describe('modelSpecOf', () => {
  it('空なら既定のモデル、一覧に無ければ undefined', () => {
    expect(modelSpecOf(backend, '')?.id).toBe('opus');
    expect(modelSpecOf(backend, 'haiku')?.id).toBe('haiku');
    expect(modelSpecOf(backend, 'my-model')).toBeUndefined();
    expect(modelSpecOf({ ...backend, defaultModel: '' }, '')).toBeUndefined();
    expect(modelSpecOf(undefined, 'opus')).toBeUndefined();
  });
});

describe('checkEffort', () => {
  it('モデルが選べる深さだけを通す（空のモデルは既定のモデルで確かめる）', () => {
    expect(checkEffort(backend, 'opus', 'max')).toBeNull();
    expect(checkEffort(backend, '', 'low')).toBeNull();
    expect(checkEffort(backend, 'opus', 'ultra')).toBe('「opusの名前」では推論の深さ「ultra」を選べません');
    expect(checkEffort(backend, 'haiku', 'low')).toBe('「haikuの名前」では推論の深さを選べません');
  });

  it('既定（空）と、一覧に無いモデル・分からないバックエンドは確かめない', () => {
    expect(checkEffort(backend, 'haiku', '')).toBeNull();
    expect(checkEffort(backend, 'my-model', 'ultra')).toBeNull();
    expect(checkEffort(undefined, 'opus', 'ultra')).toBeNull();
  });
});

describe('effortFrom / withEffort', () => {
  it('backendOptions の effort を読み書きする（空なら取り除く）', () => {
    expect(effortFrom({ effort: 'high', maxTurns: 3 })).toBe('high');
    expect(effortFrom({ effort: 3 })).toBe('');
    expect(withEffort({ maxTurns: 3 }, 'high')).toEqual({ maxTurns: 3, effort: 'high' });
    expect(withEffort({ maxTurns: 3, effort: 'high' }, '')).toEqual({ maxTurns: 3 });
  });
});

describe('利用枠（accessPrograms と backendOptions の accessProgram）', () => {
  const spec = (id: string, accessPrograms?: string[]): ModelSpec => ({
    ...model(id, []),
    ...(accessPrograms ? { accessPrograms } : {}),
  });
  const both = spec('gpt-6-sol', ['standard', 'daybreak_blue']);
  const only = spec('gpt-daybreak-blue-latest', ['daybreak_blue']);
  const standard = spec('gpt-6.2-sol', ['standard']);

  it('選ばなくても使う枠は、standard を受け付けない枠が1つだけのモデルのときだけ', () => {
    expect([both, only, standard, spec('old')].map(fixedAccessProgram)).toEqual([null, 'daybreak_blue', null, null]);
    expect([both, only, standard].map(accessProgramChoices)).toEqual([['daybreak_blue'], [], []]);
  });

  it('モデルが受け付けない枠を指摘する（一覧に無いモデルは確かめない）', () => {
    const codex = { ...backend, models: [both, standard], defaultModel: 'gpt-6-sol' };
    expect(checkAccessProgram(codex, '', 'daybreak_blue')).toBeNull();
    expect(checkAccessProgram(codex, 'gpt-6.2-sol', '')).toBeNull();
    expect(checkAccessProgram(codex, 'gpt-6.2-sol', 'daybreak_blue')).toBe(
      '「gpt-6.2-solの名前」では利用枠「daybreak_blue」を選べません',
    );
    expect(checkAccessProgram(codex, '一覧に無い', 'daybreak_blue')).toBeNull();
  });

  it('backendOptions の accessProgram を読み書きする（空なら取り除く）', () => {
    expect(accessProgramFrom({ accessProgram: 'daybreak_blue', effort: 'low' })).toBe('daybreak_blue');
    expect(accessProgramFrom({ accessProgram: 1 })).toBe('');
    expect(withAccessProgram({ effort: 'low' }, 'daybreak_blue')).toEqual({
      effort: 'low',
      accessProgram: 'daybreak_blue',
    });
    expect(withAccessProgram({ effort: 'low', accessProgram: 'daybreak_blue' }, '')).toEqual({ effort: 'low' });
  });
});
