import { expect, test } from 'vitest';
import koreanTemplates from '../../../contracts/ipc/templates-ko.json';
import { newDraft } from './model/draft';
import { commitTagText } from './model/tagInput';
import { validateAgentDraft } from './model/validation';
import { applyLanguage } from '@/shared/i18n';
import { permissionRole } from '@/shared/lib/permissionPolicy';
import type { AgentTemplate } from '@/shared/types/domain';

test('the Korean template and manual tag both produce a valid ideator input', () => {
  applyLanguage('ko');
  const templates = koreanTemplates as AgentTemplate[];
  const template = templates.find((row) => row.id === 'ideator')!;
  const draft = { ...newDraft(template, [], 0), name: '모래', backend: 'claude' };
  expect(template.label).toBe('아이디어담당');
  const manual = commitTagText([], template.label);
  expect(manual).toEqual({ ok: true, tags: ['아이디어담당'] });
  if (!manual.ok) throw Error(manual.error);

  for (const tags of [draft.tags, manual.tags]) {
    const result = validateAgentDraft({ ...draft, tags }, { templates, takenNames: [], backends: [] });
    expect(result).toMatchObject({ ok: true, input: { tags: ['아이디어담당'] } });
    if (result.ok) expect(permissionRole(templates, result.input.tags)?.id).toBe('ideator');
  }
});
