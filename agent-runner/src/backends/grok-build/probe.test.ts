// Grok Build の状態の確認の読み取り: モデルの一覧（session/new の models）と、grok の警告（標準エラー）。
import { describe, expect, it } from 'vitest';
import { catalogOf, cliWarning } from './probe.ts';

describe('モデルの一覧', () => {
  it('availableModels を選べるモデルにし、currentModelId を既定にする', () => {
    const catalog = catalogOf({
      models: {
        availableModels: [
          { modelId: 'auto-smart', name: 'Auto', description: 'Selects a model' },
          { modelId: 'grok-4.7', name: 'Grok 4.7' },
          { modelId: 'grok-4.6' },
          { name: 'no id' },
        ],
        currentModelId: 'grok-4.7',
      },
    });
    expect(catalog?.defaultModel).toBe('grok-4.7');
    expect(catalog?.models).toEqual([
      { id: 'auto-smart', label: 'Auto', description: 'Selects a model', efforts: [], defaultEffort: null },
      { id: 'grok-4.7', label: 'Grok 4.7', description: '', efforts: [], defaultEffort: null },
      { id: 'grok-4.6', label: 'grok-4.6', description: '', efforts: [], defaultEffort: null },
    ]);
  });

  it('現在のモデルが一覧になければ先頭を既定にし、一覧がなければ null', () => {
    const models = { availableModels: [{ modelId: 'a' }, { modelId: 'b' }], currentModelId: 'gone' };
    expect(catalogOf({ models })?.defaultModel).toBe('a');
    expect(catalogOf({})).toBeNull();
    expect(catalogOf({ models: { availableModels: [] } })).toBeNull();
  });
});

describe('grok の警告', () => {
  it('標準エラーの「warning: 」で始まる最初の行を返す', () => {
    const stderr = 'INFO starting\nwarning: replaced system prompt does not apply to grok-4.7\r\nwarning: second\n';
    expect(cliWarning(stderr)).toBe('replaced system prompt does not apply to grok-4.7');
  });

  it('警告がなければ null。長すぎる警告は切る', () => {
    expect(cliWarning('INFO only\n')).toBeNull();
    expect(cliWarning('warning:   \n')).toBeNull();
    expect(cliWarning(`warning: ${'x'.repeat(1000)}`)?.length).toBe(400);
  });
});
