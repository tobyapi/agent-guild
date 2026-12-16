// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { applyRuntimeSnapshot, currentActivityRevision } from '@/features/runtime';
import { backendInfo } from '@/shared/lib/backends.test-support';
import { WINDOWS_BASH_OPTION } from '@/shared/lib/permissionPolicy';
import { agentFixture, TEMPLATES } from '../model/fixtures.test-support';
import { applyAgentsSnapshot } from '../store';
import { useAgentDraft } from './useAgentDraft';

const backend = backendInfo({
  id: 'claude',
  options: [
    { key: WINDOWS_BASH_OPTION, type: 'boolean', label: 'Bash', description: '', choices: [], default: false },
    { key: 'maxTurns', type: 'number', label: 'Turns', description: '', choices: [], default: null },
  ],
});

function setup() {
  const agent = agentFixture({
    tags: ['作業者', '補助'],
    backendOptions: { [WINDOWS_BASH_OPTION]: true, maxTurns: 5 },
  });
  applyAgentsSnapshot([agent], TEMPLATES);
  applyRuntimeSnapshot(
    { runtime: { state: 'ready', message: '' }, backends: [backend], activity: { activities: [], queues: [] } },
    currentActivityRevision(),
  );
  return renderHook(() => useAgentDraft({ mode: 'edit', agentId: agent.id })).result;
}

afterEach(() => {
  cleanup();
  applyAgentsSnapshot([], []);
  applyRuntimeSnapshot(
    { runtime: { state: 'ready', message: '' }, backends: [], activity: { activities: [], queues: [] } },
    currentActivityRevision(),
  );
});

it('update は補助タグを変えても同意を保ち、先頭タグを変えたら入力値と保存値から同意を外す', () => {
  const result = setup();
  act(() => result.current.update('tags', ['作業者', '変更']));
  expect(result.current.draft.optionValues[WINDOWS_BASH_OPTION]).toBe(true);
  expect(result.current.draft.storedOptions[WINDOWS_BASH_OPTION]).toBe(true);
  act(() => result.current.update('tags', ['独自タグ', '変更']));
  expect(result.current.draft.optionValues).toEqual({ maxTurns: '5' });
  expect(result.current.draft.storedOptions).toEqual({ maxTurns: 5 });
});

it('chooseTemplate は同じ役割で同意を保ち、役割を変えて戻しても同意を復活させない', () => {
  const result = setup();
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
