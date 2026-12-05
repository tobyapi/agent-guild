import { describe, expect, it } from 'vitest';
import { changeRole, draftFromAgent, newDraft } from './draft';
import { agentFixture, BACKENDS, TEMPLATES } from './fixtures.test-support';
import { validateAgentDraft } from './validation';

const context = { backends: BACKENDS, templates: TEMPLATES, takenNames: [] };

describe('会話文体の保存', () => {
  it('新規は文体なし。性格と口調は既存の文章を保持する', () => {
    expect(newDraft(TEMPLATES[0], BACKENDS, 0).voice).toEqual({ styles: [] });
    const agent = agentFixture({ personality: '控えめ', tone: '私・丁寧語' });
    const result = validateAgentDraft(draftFromAgent(agent, BACKENDS), context);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('Empty style list was rejected');
    expect(result.input).toMatchObject({
      personality: '控えめ',
      tone: '私・丁寧語',
      voice: { styles: [] },
    });
  });

  it('旧設定を取り込み、有効な文体だけを選んだ順に保存する', () => {
    const voice = { mode: 'fixed', intensity: 'strong', styles: ['o24l', 'mivg', 'mkev', 'em6k', 'hs0y'] };
    const draft = draftFromAgent(agentFixture({ voice }), BACKENDS);
    const result = validateAgentDraft(draft, context);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('Valid styles were rejected');
    expect(result.input.voice).toEqual({ styles: ['o24l', 'mivg', 'hs0y'] });
  });

  it('役割を変えても文体設定を維持する', () => {
    const draft = draftFromAgent(agentFixture({ voice: { styles: ['hs0y'] } }), BACKENDS);
    const template = TEMPLATES[1];
    if (!template) throw new Error('Missing test template');
    expect(changeRole(draft, template, TEMPLATES).voice).toEqual(draft.voice);
  });
});
