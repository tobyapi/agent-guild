// @vitest-environment jsdom
// AI の一覧が届く前に開いた編集画面: 触っていない同意と詳細設定は、届く前・届いた後・途切れた後のどこで保存しても変わらない。
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyRuntimeSnapshot, currentActivityRevision, useBackends } from '@/features/runtime';
import { applyLanguage } from '@/shared/i18n';
import { backendInfo } from '@/shared/lib/backends.test-support';
import { WINDOWS_BASH_OPTION } from '@/shared/lib/permissionPolicy';
import type { BackendInfo } from '@/shared/types/domain';
import { withOptionValue } from '../model/backendOptions';
import { agentFixture, allCapabilities, TEMPLATES } from '../model/fixtures.test-support';
import { validateAgentDraft } from '../model/validation';
import { applyAgentsSnapshot } from '../store';
import { useAgentDraft } from './useAgentDraft';

const spec = { description: '', choices: [] };
const claude = backendInfo({
  id: 'claude',
  options: [
    { ...spec, key: WINDOWS_BASH_OPTION, type: 'boolean', label: 'Bash', default: false },
    { ...spec, key: 'operationCheck', type: 'boolean', label: 'Check', default: true },
    { ...spec, key: 'maxTurns', type: 'number', label: 'Turns', default: null },
  ],
});
const other = backendInfo({ id: 'codex' });
const saved = { [WINDOWS_BASH_OPTION]: true, operationCheck: false, maxTurns: 5, effort: 'high' };

function applyBackends(backends: BackendInfo[]) {
  applyRuntimeSnapshot(
    { runtime: { state: 'ready', message: '' }, backends, activity: { activities: [], queues: [] } },
    currentActivityRevision(),
  );
}

/** 一覧が届く前に、保存済みの設定を持つ人を開く */
function openEarly(first: BackendInfo[] = []) {
  const agent = agentFixture({ permissions: allCapabilities, backendOptions: saved });
  applyAgentsSnapshot([agent], TEMPLATES);
  applyBackends(first);
  const { result } = renderHook(() => {
    const state = useAgentDraft({ mode: 'edit', agentId: agent.id });
    return { state, result: validateAgentDraft(state.draft, { backends: useBackends(), takenNames: [] }) };
  });
  return {
    act: (change: (state: ReturnType<typeof useAgentDraft>) => void) => act(() => change(result.current.state)),
    /** いま保存すると書かれる固有設定 */
    options: () => (result.current.result.ok ? result.current.result.input.backendOptions : null),
  };
}

const arrive = (backends: BackendInfo[]) => act(() => applyBackends(backends));

beforeEach(() => applyLanguage('ja'));
afterEach(() => {
  cleanup();
  applyAgentsSnapshot([], []);
  applyBackends([]);
});

describe('触っていない固有設定', () => {
  it.each([
    ['一覧が空', []],
    ['ほかの AI だけ届いている', [other]],
  ])('%sのうちに開いても、届く前と後の保存で変わらない', (_, first) => {
    const editor = openEarly(first);
    expect(editor.options()).toEqual(saved);
    arrive([claude, other]);
    expect(editor.options()).toEqual(saved);
  });

  it('届く前にほかの項目を変えても残り、届いた後に一覧が途切れても残る', () => {
    const editor = openEarly();
    editor.act((state) => state.update('role', '別の担当'));
    arrive([claude]);
    expect(editor.options()).toEqual(saved);
    arrive([]);
    expect(editor.options()).toEqual(saved);
    arrive([claude]);
    expect(editor.options()).toEqual(saved);
  });
});

describe('自分で変えた固有設定', () => {
  it('届く前に「コマンドを実行」をオフにすると、同意だけが消える', () => {
    const editor = openEarly();
    editor.act((state) => state.setPermission('runCommands', false));
    const rest = { operationCheck: false, maxTurns: 5, effort: 'high' };
    expect(editor.options()).toEqual(rest);
    arrive([claude]);
    expect(editor.options()).toEqual(rest);
    editor.act((state) => state.setPermission('runCommands', true));
    expect(editor.options()).toEqual(rest);
  });

  it('同意のスイッチと詳細設定の変更は、そのあと一覧が途切れても元に戻らない', () => {
    const editor = openEarly();
    arrive([claude]);
    editor.act((state) =>
      state.update('optionValues', withOptionValue(state.draft.optionValues, WINDOWS_BASH_OPTION, false)),
    );
    editor.act((state) => state.update('optionValues', withOptionValue(state.draft.optionValues, 'maxTurns', '8')));
    const changed = { operationCheck: false, maxTurns: 8, effort: 'high' };
    expect(editor.options()).toEqual(changed);
    arrive([]);
    expect(editor.options()).toEqual(changed);
    arrive([claude]);
    expect(editor.options()).toEqual(changed);
  });
});
