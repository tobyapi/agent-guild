import { expect, test } from 'vitest';
import koreanTemplates from '../../../contracts/ipc/templates-ko.json';
import { newDraft } from './model/draft';
import { validateAgentDraft } from './model/validation';
import { applyLanguage } from '@/shared/i18n';
import { defaultRoleName } from '@/shared/lib/channelRoles';
import { permissionRole } from '@/shared/lib/permissionPolicy';
import type { AgentTemplate } from '@/shared/types/domain';

// The head tag only picks the role card a new agent starts with (and its default permissions); later roles are per channel.
test('the Korean template starts a new agent as the reviewer role card', () => {
  applyLanguage('ko');
  const templates = koreanTemplates as AgentTemplate[];
  const template = templates.find((row) => row.id === 'expert')!;
  const draft = { ...newDraft(template, [], 0), name: '모래', backend: 'claude' };
  expect(template.label).toBe('리뷰어');
  const result = validateAgentDraft(draft, { takenNames: [], backends: [] });
  expect(result).toMatchObject({ ok: true, input: { tags: ['리뷰어'] } });
  if (!result.ok) throw Error('rejected');
  expect(defaultRoleName(templates, result.input)).toBe('role-expert');
  expect(permissionRole(templates, result.input.tags)?.id).toBe('expert');
});

test('saved tags with the old name of the role still start as the reviewer card, and the retired role has none', () => {
  const templates = koreanTemplates as AgentTemplate[];
  for (const tag of ['専門家', 'Expert', '专家', '專家', '전문가'])
    expect(defaultRoleName(templates, { tags: [tag] }), tag).toBe('role-expert');
  for (const tag of ['発案者', 'Ideator', '创意者', '發想者', '아이디어담당', '発想役'])
    expect(defaultRoleName(templates, { tags: [tag] }), tag).toBeNull();
});
