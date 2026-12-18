// agy のログインの確認とモデルの一覧（偽の ACP エージェント。本物の agy は呼ばない）。
import { describe, expect, it, vi } from 'vitest';
import { FAKE_ACP_AGENT, trackSpawns, useTempRoot } from '../acp/acp.test-support.ts';
import { catalogOf, probeAccount, splitModel } from './probe.ts';

const closures = vi.hoisted(() => [] as Promise<void>[]);
vi.mock('node:child_process', async (importOriginal) =>
  trackSpawns(await importOriginal<typeof import('node:child_process')>(), closures),
);
const root = useTempRoot(closures);

describe('モデルの一覧', () => {
  it('末尾の深さを分ける（深さが付かない名前はそのまま）', () => {
    expect(splitModel('gemini-4-neon-xhigh')).toEqual({ base: 'gemini-4-neon', effort: 'xhigh' });
    expect(splitModel('gemini-pro-orchestrator')).toEqual({ base: 'gemini-pro-orchestrator', effort: null });
  });

  it('深さごとの一覧を、モデルと選べる深さ（浅い順）にまとめる', () => {
    const catalog = catalogOf(
      [
        { modelId: 'gemini-4-neon-high', name: 'Gemini 4 Neon (High)' },
        { modelId: 'gemini-4-neon-xhigh', name: 'Gemini 4 Neon (XHigh)' },
        { modelId: 'gemini-4-neon-low', name: 'Gemini 4 Neon (Low)' },
        { modelId: 'claude-opus-5-5-low', name: 'Claude Opus 5.5 (Low)' },
        { modelId: 'gemini-pro-orchestrator', name: 'Orchestrator (Carbon)' },
        'broken',
      ],
      'gemini-4-neon-high',
    );
    expect(catalog).toEqual({
      defaultModel: 'gemini-4-neon',
      models: [
        {
          id: 'gemini-4-neon',
          label: 'Gemini 4 Neon',
          description: '',
          efforts: ['low', 'high', 'xhigh'],
          defaultEffort: 'high',
        },
        { id: 'claude-opus-5-5', label: 'Claude Opus 5.5', description: '', efforts: ['low'], defaultEffort: 'low' },
        {
          id: 'gemini-pro-orchestrator',
          label: 'Orchestrator',
          description: '',
          efforts: [],
          defaultEffort: null,
        },
      ],
    });
    expect(catalogOf([], undefined)).toBeNull();
  });
});

describe('保存済みのログインの確認', () => {
  const probe = async (mode: string) => probeAccount(process.execPath, [await root.script(FAKE_ACP_AGENT), mode]);

  it('セッションを作れたら、契約の名前とモデルの一覧を返す', async () => {
    const account = await probe('ok');
    expect(account).toMatchObject({ signedIn: true, tier: 'Fake Tier' });
    expect(account.catalog?.defaultModel).toBe('alpha');
    expect(account.catalog?.models.map((model) => [model.id, model.efforts])).toEqual([
      ['alpha', ['low', 'high']],
      ['beta', []],
    ]);
  });

  it('認証を求められたら、ログインしていないとする', async () => {
    expect(await probe('signedout')).toEqual({ signedIn: false, tier: null, catalog: null });
  });
});
