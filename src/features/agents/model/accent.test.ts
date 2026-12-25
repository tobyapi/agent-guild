import { describe, expect, it } from 'vitest';
import type { AgentTemplate } from '@/shared/types/domain';
import { agentAccent, primaryTag, tagAccent } from './accent';
import { agentFixture, TEMPLATES } from './fixtures.test-support';

describe('tagAccent / agentAccent', () => {
  it('タグを先頭に持つテンプレートの accent（NFKC＋大文字小文字無視で照合）', () => {
    expect(tagAccent(TEMPLATES, '作業者')).toBe('worker');
    expect(tagAccent(TEMPLATES, ' 専門家 ')).toBe('expert');
    expect(tagAccent(TEMPLATES, 'リサーチ')).toBeNull();
    expect(tagAccent(TEMPLATES, null)).toBeNull();
  });

  it('accent が null のテンプレートや、先頭以外のタグの一致は中立', () => {
    const base = TEMPLATES[0];
    if (!base) throw new Error('テンプレートがありません');
    const neutral: AgentTemplate[] = [
      { ...base, accent: null, defaults: { ...base.defaults, tags: ['Draft', '作業者'] } },
    ];
    expect(tagAccent(neutral, 'draft')).toBeNull();
    expect(tagAccent(neutral, '作業者')).toBeNull();
  });

  it('エージェントの色は先頭のタグで決まる', () => {
    expect(agentAccent(TEMPLATES, agentFixture({ tags: ['専門家', '作業者'] }))).toBe('expert');
    expect(agentAccent(TEMPLATES, agentFixture({ tags: ['実装', '作業者'] }))).toBeNull();
    expect(primaryTag(agentFixture({ tags: [] }))).toBeNull();
  });
});

describe('tagAccent（言語ちがいの肩書き）', () => {
  it('テンプレートの肩書きは、どの言語の表示名で付いていても同じ色になる', () => {
    expect(tagAccent(TEMPLATES, '専門家')).toBe('expert');
    expect(tagAccent(TEMPLATES, 'Expert')).toBe('expert');
    expect(tagAccent(TEMPLATES, '전문가')).toBe('expert');
  });
});
