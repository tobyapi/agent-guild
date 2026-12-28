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

const worker = template('作業者');
const expert = template('レビュアー');

/** Windows の Bash に同意した作業者を編集で開く */
function openConsentedWorker() {
  const agent = agentFixture({
    tags: ['作業者', '補助'],
    ...written,
    permissions: { ...worker.defaults.permissions },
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

describe('編集中の役割', () => {
  it('編集画面では役割を選べない: タグ・担当・得意分野・スイッチ・同意は保存された値のまま', () => {
    const result = openConsentedWorker();
    const before = result.current.draft;
    act(() => result.current.chooseTemplate(expert));
    expect(result.current.draft).toEqual(before);
    expect(result.current.draft).toMatchObject({ tags: ['作業者', '補助'], ...written });
  });
});

describe('隔離なし実行（Windows の Bash）の同意', () => {
  it('ほかの項目を変えても同意を保つ', () => {
    const result = openConsentedWorker();
    act(() => result.current.update('role', '別の担当'));
    act(() => result.current.setPermission('webFetch', false));
    expect(result.current.draft.optionValues[WINDOWS_BASH_OPTION]).toBe(true);
    expect(result.current.draft.storedOptions[WINDOWS_BASH_OPTION]).toBe(true);
  });

  it('「コマンドを実行」をオフにすると入力値と保存値から同意だけを外し、オンに戻しても同意はオフのまま', () => {
    const result = openConsentedWorker();
    act(() => result.current.setPermission('runCommands', false));
    expect(result.current.draft.optionValues).toEqual({ maxTurns: '5' });
    expect(result.current.draft.storedOptions).toEqual({ maxTurns: 5 });
    act(() => result.current.setPermission('runCommands', true));
    expect(result.current.draft.permissions.runCommands).toBe(true);
    expect(result.current.draft.optionValues).toEqual({ maxTurns: '5' });
    expect(result.current.draft.storedOptions).toEqual({ maxTurns: 5 });
  });

  it('コマンドがオフのまま同意だけ残っていた人も、オンにしたときは同意し直しになる', () => {
    const agent = agentFixture({ backendOptions: { [WINDOWS_BASH_OPTION]: true } });
    expect(agent.permissions.runCommands).toBe(false);
    applyAgentsSnapshot([agent], TEMPLATES);
    applyBackends([bashBackend]);
    const { result } = renderHook(() => useAgentDraft({ mode: 'edit', agentId: agent.id }));
    act(() => result.current.setPermission('runCommands', true));
    expect(result.current.draft.optionValues).toEqual({});
  });

  it('作成中は同じ役割で同意を保ち、役割を選び直すと外す（戻しても復活させない）', () => {
    applyAgentsSnapshot([], TEMPLATES);
    applyBackends([bashBackend]);
    const { result } = renderHook(() => useAgentDraft({ mode: 'create', templateId: worker.id }));
    act(() => result.current.update('optionValues', { [WINDOWS_BASH_OPTION]: true, maxTurns: '5' }));
    act(() => result.current.chooseTemplate(worker));
    expect(result.current.draft.optionValues[WINDOWS_BASH_OPTION]).toBe(true);
    act(() => result.current.chooseTemplate(expert));
    expect(result.current.draft.tags).toEqual(['レビュアー']);
    expect(result.current.draft.optionValues).toEqual({ maxTurns: '5' });
    act(() => result.current.chooseTemplate(worker));
    expect(result.current.draft.optionValues[WINDOWS_BASH_OPTION]).toBeUndefined();
  });

  it('作成中に「役割の初期値に戻す」と、コマンドを許さない役割なら同意も外す', () => {
    const quiet = { ...expert, defaults: { ...expert.defaults, permissions: { ...expert.defaults.permissions } } };
    quiet.defaults.permissions.runCommands = false;
    applyAgentsSnapshot([], [quiet]);
    applyBackends([bashBackend]);
    const { result } = renderHook(() => useAgentDraft({ mode: 'create', templateId: quiet.id }));
    act(() => result.current.setPermission('runCommands', true));
    act(() => result.current.update('optionValues', { [WINDOWS_BASH_OPTION]: true }));
    act(() => result.current.resetPermissions());
    expect(result.current.draft.permissions).toEqual(quiet.defaults.permissions);
    expect(result.current.draft.explicitPermissions).toEqual([]);
    expect(result.current.draft.optionValues).toEqual({});
  });
});

describe('新規作成で権限のスイッチを操作した後の、役割の選び直し', () => {
  /** Codex は「外も読む」を止められないので、オフを明示すると実行を断る */
  const codex = backendInfo({ id: 'codex', unrestricted: ['readAnywhere'] });

  it.each(['ready', 'needs_auth'] as const)('「外も読む」をオフにすると Codex でなく Claude（%s）を選ぶ', (status) => {
    applyAgentsSnapshot([], TEMPLATES);
    applyBackends([codex, { ...bashBackend, status }]);
    const { result } = renderHook(() => useAgentDraft({ mode: 'create', templateId: worker.id }));
    expect(result.current.draft.backend).toBe('codex');
    act(() => result.current.setPermission('readAnywhere', false));
    act(() => result.current.chooseTemplate(expert));
    expect(result.current.draft).toMatchObject({ backend: 'claude', tags: ['レビュアー'] });
    expect(result.current.draft.permissions).toEqual({ ...worker.defaults.permissions, readAnywhere: false });
  });
});

describe('画面の言語の切り替え', () => {
  it('プリセットそのままの性格は新しい言語の文面にし、書き換えた口調には触れない', () => {
    applyAgentsSnapshot([], TEMPLATES);
    const { result } = renderHook(() => useAgentDraft({ mode: 'create', templateId: null }));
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

  it('役割は渡された今のチャンネルでの役割にし、なければ保存されたタグから選ぶ', () => {
    const source = agentFixture({ tags: ['作業者', '調査'] });
    const outsider = agentFixture({ id: 'a2', name: 'ソラ', tags: ['見習い'] });
    applyAgentsSnapshot([source, outsider], TEMPLATES);
    const opened = () => {
      const { result, unmount } = renderHook(() => useAgentDraft(useAgentsStore.getState().editor as EditorTarget));
      const { templateId, draft } = result.current;
      unmount();
      return { templateId, tags: draft.tags };
    };
    openAgentDuplicate(source, 'role-expert');
    expect(opened()).toEqual({ templateId: 'expert', tags: ['レビュアー'] });
    openAgentDuplicate(source, null);
    expect(opened()).toEqual({ templateId: 'worker', tags: ['作業者'] });
    openAgentDuplicate(outsider, null);
    expect(opened()).toEqual({ templateId: null, tags: [] });
  });
});
