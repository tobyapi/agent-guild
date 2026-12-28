import { describe, expect, it } from 'vitest';
import { MOCK_RETIRED_ROLE_TEXTS, MOCK_TEMPLATES } from './seedTemplates';

const fixtures = import.meta.glob<{ templates: unknown; retiredRoleTexts: unknown }>('/contracts/ipc/snapshot.json', {
  eager: true,
  import: 'default',
});

describe('モックのテンプレート', () => {
  it('契約の実例（contracts/ipc/snapshot.json）のテンプレート一覧と一致する', () => {
    expect(MOCK_TEMPLATES).toEqual(fixtures['/contracts/ipc/snapshot.json']?.templates);
  });
  it('いまは無い役割の担当の書き出しも、契約の実例と一致する', () => {
    expect(MOCK_RETIRED_ROLE_TEXTS).toEqual(fixtures['/contracts/ipc/snapshot.json']?.retiredRoleTexts);
  });
});
