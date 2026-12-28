import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AgentInput } from '@/shared/types/domain';
import { agentInput } from './agent.test-support';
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
    expert: ['expert-collaboration', 'universal-critique'],
    manager: ['eli5', 'reflection', 'universal-manager'],
  };
  for (const template of snapshot.templates) {
    const input = { ...original, ...template.defaults, name: template.label };
    const agent = await transport.invoke('create_agent', { input });
    const skills = await transport.invoke('list_skills', { agentId: agent.id });
    expect(skills.map((skill) => skill.name).sort()).toEqual([...template.builtinSkills].sort());
    expect([...template.builtinSkills].sort()).toEqual(expectedSkills[template.id]);
    expect(skills.every((skill) => skill.source?.kind === 'builtin')).toBe(true);
  }
  const expert = snapshot.templates.find((item) => item.id === 'expert')!;
  const manager = snapshot.templates.find((item) => item.id === 'manager')!;
  const input = agentInput({ ...expert.defaults, name: 'アカペン' });
  const created = await transport.invoke('create_agent', { input });
  const names = async () =>
    (await transport.invoke('list_skills', { agentId: created.id })).map((skill) => skill.name).sort();
  expect(await names()).toEqual(['expert-collaboration', 'universal-critique']);
  const skills = await transport.invoke('list_skills', { agentId: created.id });
  await transport.invoke('delete_skill', { id: skills.find((skill) => skill.name === 'universal-critique')!.id });
  // 保存しても、違うタグが届いても、外したスキルは戻らず、別の役割のスキルも付かない
  for (const defaults of [expert.defaults, manager.defaults]) {
    const updated = await transport.invoke('update_agent', { id: created.id, input: { ...input, ...defaults } });
    expect(updated.tags).toEqual(expert.defaults.tags);
    expect(await names()).toEqual(['expert-collaboration']);
  }
});
