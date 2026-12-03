import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AgentInput } from '@/shared/types/domain';
import { createHarness } from './harness.test-support';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('役割に応じた既定スキルを付け、通常の保存では外したものを復活させない', async () => {
  const { transport } = await createHarness({ demo: false });
  const snapshot = await transport.invoke('get_snapshot', {});
  const starter = snapshot.agents[0]!;
  const original: AgentInput = { ...starter };
  expect(await transport.invoke('list_skills', { agentId: starter.id })).toEqual([]);
  const expectedSkills: Record<string, string[]> = {
    worker: [],
    ideator: ['concept-shift', 'introspection'],
    expert: ['expert-collaboration', 'universal-critique'],
    manager: ['eli5', 'reflection', 'universal-manager'],
    sandboxed: [],
  };
  for (const template of snapshot.templates) {
    const input = { ...original, ...template.defaults, name: template.label };
    const agent = await transport.invoke('create_agent', { input });
    const skills = await transport.invoke('list_skills', { agentId: agent.id });
    expect(skills.map((skill) => skill.name).sort()).toEqual([...template.builtinSkills].sort());
    expect([...template.builtinSkills].sort()).toEqual(expectedSkills[template.id]);
    expect(skills.every((skill) => skill.source?.kind === 'builtin')).toBe(true);
  }
  const ideator = snapshot.templates.find((item) => item.id === 'ideator')!;
  const input = { ...original, ...ideator.defaults };
  await transport.invoke('update_agent', { id: starter.id, input });
  const initial = await transport.invoke('list_skills', { agentId: starter.id });
  expect(initial).toHaveLength(2);
  await transport.invoke('delete_skill', { id: initial.find((skill) => skill.name === 'introspection')!.id });
  await transport.invoke('update_agent', { id: starter.id, input });
  const saved = await transport.invoke('list_skills', { agentId: starter.id });
  expect(saved.map((skill) => skill.name)).toEqual(['concept-shift']);
  const expert = snapshot.templates.find((item) => item.id === 'expert')!;
  await transport.invoke('update_agent', { id: starter.id, input: { ...original, ...expert.defaults } });
  const changed = await transport.invoke('list_skills', { agentId: starter.id });
  expect(changed.map((skill) => skill.name).sort()).toEqual([
    'concept-shift',
    'expert-collaboration',
    'universal-critique',
  ]);
});
