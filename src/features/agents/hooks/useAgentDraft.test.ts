// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyRuntimeSnapshot, currentActivityRevision } from '@/features/runtime';
import { applyLanguage } from '@/shared/i18n';
import { backendInfo } from '@/shared/lib/backends.test-support';
import { WINDOWS_BASH_OPTION } from '@/shared/lib/permissionPolicy';
import type { BackendInfo } from '@/shared/types/domain';
import { agentFixture, TEMPLATES } from '../model/fixtures.test-support';
import { personalitiesIn } from '../model/personas/personalities';
import { tonesIn } from '../model/personas/tones';
import { applyAgentsSnapshot, closeAgentEditor, openAgentDuplicate, useAgentsStore } from '../store';
import type { EditorTarget } from '../store';
import { useAgentDraft } from './useAgentDraft';

const template = (label: string) => TEMPLATES.find((candidate) => candidate.label === label)!;
const written = { role: '調べもの担当', expertise: '統計' };
const bashBackend = backendInfo({
  id: 'claude',
  options: [
    { key: WINDOWS_BASH_OPTION, type: 'boolean', label: 'Bash', description: '', choices: [], default: false },
    { key: 'maxTurns', type: 'number', label: 'Turns', description: '', choices: [], default: null },
  ],
});

function applyBackends(backends: BackendInfo[]) {
  applyRuntimeSnapshot(
    { runtime: { state: 'ready', message: '' }, backends, activity: { activities: [], queues: [] } },
    currentActivityRevision(),
  );
}

/** Windows の Bash に同意した作業者を編集で開く */
function openConsentedWorker() {
  const agent = agentFixture({
    tags: ['作業者', '補助'],
    backendOptions: { [WINDOWS_BASH_OPTION]: true, maxTurns: 5 },
  });
  applyAgentsSnapshot([agent], TEMPLATES);
  applyBackends([bashBackend]);
  return renderHook(() => useAgentDraft({ mode: 'edit', agentId: agent.id })).result;
}

beforeEach(() => applyLanguage('ja'));
afterEach(() => {
  cleanup();
  closeAgentEditor();
  applyAgentsSnapshot([], []);
  applyBackends([]);
  applyLanguage('ja');
});

describe('編集中の役割の変更', () => {
  it('担当と得意分野は書いた文面を保ち、合わせると選んだときだけ新しい役割の初期値にする', () => {
    applyAgentsSnapshot([agentFixture({ tags: ['作業者'], ...written })], TEMPLATES);
    const { result } = renderHook(() => useAgentDraft({ mode: 'edit', agentId: 'a1' }));
    expect(result.current.roleFollow).toBeNull();
    const manager = template('マネージャー');
    act(() => result.current.chooseTemplate(manager));
    expect(result.current.draft.tags[0]).toBe('マネージャー');
    expect(result.current.draft).toMatchObject(written);
    expect(result.current.roleFollow?.template.id).toBe(manager.id);
    expect(result.current.roleTextsFollowed).toBe(false);

    act(() => result.current.followRoleTexts(true));
    expect(result.current.draft).toMatchObject({
      role: manager.defaults.role,
      expertise: manager.defaults.expertise,
    });
    expect(result.current.roleTextsFollowed).toBe(true);
    act(() => result.current.followRoleTexts(false));
    expect(result.current.draft).toMatchObject(written);

    // 合わせたまま別の役割へ変えると、合わせる前の文面に戻してから尋ね直す
    act(() => result.current.followRoleTexts(true));
    const expert = template('専門家');
    act(() => result.current.chooseTemplate(expert));
    expect(result.current.draft.tags[0]).toBe('専門家');
    expect(result.current.draft).toMatchObject(written);
    expect(result.current.roleFollow?.template.id).toBe(expert.id);
    expect(result.current.roleTextsFollowed).toBe(false);
  });
});

describe('隔離なし実行（Windows の Bash）の同意', () => {
  it('update は補助タグを変えても同意を保ち、先頭タグを変えたら入力値と保存値から同意を外す', () => {
    const result = openConsentedWorker();
    act(() => result.current.update('tags', ['作業者', '変更']));
    expect(result.current.draft.optionValues[WINDOWS_BASH_OPTION]).toBe(true);
    expect(result.current.draft.storedOptions[WINDOWS_BASH_OPTION]).toBe(true);
    act(() => result.current.update('tags', ['独自タグ', '変更']));
    expect(result.current.draft.optionValues).toEqual({ maxTurns: '5' });
    expect(result.current.draft.storedOptions).toEqual({ maxTurns: 5 });
  });

  it('chooseTemplate は同じ役割で同意を保ち、役割を変えて戻しても同意を復活させない', () => {
    const result = openConsentedWorker();
    const worker = TEMPLATES.find((t) => t.id === 'worker')!;
    const expert = TEMPLATES.find((t) => t.id === 'expert')!;
    act(() => result.current.chooseTemplate(worker));
    expect(result.current.draft.optionValues[WINDOWS_BASH_OPTION]).toBe(true);
    act(() => result.current.chooseTemplate(expert));
    expect(result.current.draft.tags).toEqual(['専門家', '補助']);
    expect(result.current.draft.optionValues).toEqual({ maxTurns: '5' });
    expect(result.current.draft.storedOptions).toEqual({ maxTurns: 5 });
    act(() => result.current.chooseTemplate(worker));
    expect(result.current.draft.optionValues[WINDOWS_BASH_OPTION]).toBeUndefined();
  });
});

describe('画面の言語の切り替え', () => {
  it('プリセットそのままの性格は新しい言語の文面にし、書き換えた口調には触れない', () => {
    applyAgentsSnapshot([], TEMPLATES);
    const { result } = renderHook(() => useAgentDraft({ mode: 'create', templateId: null, headTag: null }));
    const preset = personalitiesIn('ja')[1]!;
    act(() => {
      result.current.update('personality', preset.text);
      result.current.update('tone', `${tonesIn('ja')[0]!.text}（ただし語尾は短く）`);
    });
    const tone = result.current.draft.tone;
    act(() => applyLanguage('en'));
    expect(result.current.draft.personality).toBe(personalitiesIn('en').find(({ id }) => id === preset.id)!.text);
    expect(result.current.draft.tone).toBe(tone);
    act(() => applyLanguage('ko'));
    act(() => applyLanguage('ja'));
    expect(result.current.draft.personality).toBe(preset.text);
  });
});

describe('複製から開いた作成', () => {
  it('コピー元の見た目と人格を当てはめ、名前は「〜のコピー」にする', () => {
    const source = agentFixture({
      tags: ['作業者', '調査'],
      name: 'ハル',
      avatar: '🌙',
      color: '#7ca2f6',
      ...written,
      personality: '慎重',
      tone: 'です・ます',
    });
    source.persona = { ...source.persona, instructions: '結論から書く。', intensity: 'rich' };
    applyAgentsSnapshot([source], TEMPLATES);
    const name = openAgentDuplicate(source);
    const target = useAgentsStore.getState().editor as EditorTarget;
    expect(target).toMatchObject({ mode: 'create' });
    const { result } = renderHook(() => useAgentDraft(target));
    expect(result.current.draft).toMatchObject({
      name,
      avatar: '🌙',
      color: '#7ca2f6',
      ...written,
      personality: '慎重',
      tone: 'です・ます',
    });
    expect(name).not.toBe('ハル');
    expect(result.current.draft.persona).toMatchObject({ instructions: '結論から書く。', intensity: 'rich' });
    expect(result.current.draft.tags[0]).toBe('作業者');
  });
});
