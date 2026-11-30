// @vitest-environment jsdom
// Codex の利用枠（Daybreak Blue）: 枠を申告するモデルでだけ選べ、保存・読み直しで保たれ、モデルを変えると既定に戻る
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentInput, BackendInfo, ModelSpec } from '@/shared/types/domain';
import { BrainFields } from './BrainFields';
import { changeModel, draftFromAgent, newDraft, type AgentDraft } from '../../model/draft';
import { validateAgentDraft } from '../../model/validation';
import { agentFixture, BACKENDS, TEMPLATES } from '../../model/fixtures.test-support';

const model = (id: string, label: string, accessPrograms?: string[]): ModelSpec => ({
  id,
  label,
  description: '',
  efforts: ['low', 'high'],
  defaultEffort: 'low',
  ...(accessPrograms ? { accessPrograms } : {}),
});
const codex: BackendInfo = {
  ...BACKENDS[1]!,
  models: [
    model('gpt-6.2-sol', 'GPT-6.2 Sol', ['standard']),
    model('gpt-6-sol', 'GPT-6 Sol', ['standard', 'daybreak_blue']),
    model('gpt-daybreak-blue-latest', 'Daybreak Blue', ['daybreak_blue']),
  ],
  defaultModel: 'gpt-6.2-sol',
};
const catalog = [codex];
vi.mock('@/features/runtime', async (original) => ({
  ...(await original<typeof import('@/features/runtime')>()),
  useBackends: () => catalog,
}));
afterEach(cleanup);

function Harness({ onSave, saved }: { onSave: (input: AgentInput) => void; saved?: AgentInput }) {
  const initial: AgentDraft = saved
    ? draftFromAgent(agentFixture(saved), catalog)
    : { ...newDraft(TEMPLATES[0], catalog, 0), name: 'セキュリティ', backend: 'codex' };
  const [draft, setDraft] = useState(initial);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const result = validateAgentDraft(draft, { backends: catalog, templates: TEMPLATES, takenNames: [] });
        if (!result.ok) throw new Error(JSON.stringify(result));
        onSave(result.input);
      }}
    >
      <BrainFields
        draft={draft}
        errors={{}}
        optionErrors={{}}
        update={(key, value) => setDraft((current) => ({ ...current, [key]: value }))}
        onBackend={() => undefined}
        onModel={(id) => setDraft((current) => changeModel(current, id, codex))}
      />
      <button type="submit">保存</button>
    </form>
  );
}

const modelSelect = () => screen.getByRole<HTMLSelectElement>('combobox', { name: 'モデル' });
const programSelect = () => screen.queryByRole<HTMLSelectElement>('combobox', { name: '利用枠' });
const optionsOf = (select: HTMLSelectElement | null) =>
  [...(select?.options ?? [])].map((option) => [option.value, option.textContent]);

describe('利用枠（Daybreak Blue）', () => {
  it('standard だけのモデル（既定のモデル）では出さない', () => {
    render(<Harness onSave={vi.fn()} />);
    expect(programSelect()).toBeNull();
    fireEvent.change(modelSelect(), { target: { value: 'gpt-6.2-sol' } });
    expect(programSelect()).toBeNull();
  });

  it('GPT-6 Sol では Daybreak Blue を選べ、保存して開き直しても保たれる', () => {
    const onSave = vi.fn<(input: AgentInput) => void>();
    const view = render(<Harness onSave={onSave} />);
    fireEvent.change(modelSelect(), { target: { value: 'gpt-6-sol' } });
    expect(optionsOf(programSelect())).toEqual([
      ['', '既定（標準）'],
      ['daybreak_blue', 'Daybreak Blue'],
    ]);
    fireEvent.change(programSelect()!, { target: { value: 'daybreak_blue' } });
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    const saved = onSave.mock.calls[0]![0];
    expect(saved).toMatchObject({ model: 'gpt-6-sol', backendOptions: { accessProgram: 'daybreak_blue' } });
    view.unmount();
    render(<Harness onSave={onSave} saved={saved} />);
    expect(programSelect()?.value).toBe('daybreak_blue');
  });

  it('枠に対応しないモデルへ変えると既定に戻し、保存に枠を残さない', () => {
    const onSave = vi.fn<(input: AgentInput) => void>();
    render(<Harness onSave={onSave} />);
    fireEvent.change(modelSelect(), { target: { value: 'gpt-6-sol' } });
    fireEvent.change(programSelect()!, { target: { value: 'daybreak_blue' } });
    fireEvent.change(modelSelect(), { target: { value: 'gpt-6.2-sol' } });
    expect(programSelect()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(onSave.mock.calls[0]![0].backendOptions).not.toHaveProperty('accessProgram');
  });

  it('Daybreak Blue 専用のモデルは「既定（Daybreak Blue）」だけを示す（選ばなくてもその枠で動く）', () => {
    render(<Harness onSave={vi.fn()} />);
    fireEvent.change(modelSelect(), { target: { value: 'gpt-daybreak-blue-latest' } });
    expect(optionsOf(programSelect())).toEqual([['', '既定（Daybreak Blue）']]);
  });

  it('保存されている枠がモデルの受け付ける枠なら、選択肢に無くてもそのまま示し、受け付けない枠は「選べません」と示す', () => {
    const saved = (model: string, accessProgram: string) =>
      ({ ...agentFixture(), backend: 'codex', model, backendOptions: { accessProgram } }) as AgentInput;
    const first = render(<Harness onSave={vi.fn()} saved={saved('gpt-daybreak-blue-latest', 'daybreak_blue')} />);
    expect(programSelect()?.value).toBe('daybreak_blue');
    expect(optionsOf(programSelect())).toEqual([
      ['', '既定（Daybreak Blue）'],
      ['daybreak_blue', 'Daybreak Blue'],
    ]);
    first.unmount();
    render(<Harness onSave={vi.fn()} saved={saved('gpt-6.2-sol', 'daybreak_blue')} />);
    expect(optionsOf(programSelect()).at(-1)).toEqual(['daybreak_blue', 'Daybreak Blue（このモデルでは選べません）']);
  });
});
