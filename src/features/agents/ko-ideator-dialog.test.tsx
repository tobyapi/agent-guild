// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import koreanTemplates from '../../../contracts/ipc/templates-ko.json';
import { agentsApi } from './api';
import { AgentEditorDialog } from './components/AgentEditorDialog';
import { BACKENDS } from './model/fixtures.test-support';
import { applyAgentsSnapshot, getAllAgents, openAgentCreator } from './store';
import { applyRuntimeSnapshot, currentActivityRevision } from '@/features/runtime';
import { applyLanguage } from '@/shared/i18n';
import { defaultRoleName } from '@/shared/lib/channelRoles';
import type { AgentTemplate } from '@/shared/types/domain';

test('the Korean ideator card saves one agent that starts as the ideator role card', async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  applyLanguage('ko');
  const templates = koreanTemplates as AgentTemplate[];
  applyAgentsSnapshot([], templates);
  applyRuntimeSnapshot(
    { runtime: { state: 'ready', message: '' }, backends: BACKENDS, activity: { activities: [], queues: [] } },
    currentActivityRevision(),
  );
  const create = vi.spyOn(agentsApi, 'create');
  openAgentCreator(null);
  render(<AgentEditorDialog channels={[]} onOpenSkillLibrarySettings={() => {}} />);
  fireEvent.click(screen.getByRole('radio', { name: /아이디어담당/ }));
  fireEvent.change(screen.getByRole('textbox', { name: /이름/ }), { target: { value: '모래' } });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '만들기' }));
    expect(create).toHaveBeenCalledTimes(1);
    await create.mock.results[0]!.value;
  });

  expect(getAllAgents()).toHaveLength(1);
  const saved = getAllAgents()[0]!;
  expect(saved).toMatchObject({ name: '모래', tags: ['아이디어담당'] });
  expect(defaultRoleName(templates, saved)).toBe('role-ideator');
});
