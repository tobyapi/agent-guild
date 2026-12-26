// @vitest-environment jsdom
// 人格レシピ: 書き出し（取り消しは何も言わない）・読み込み（読めなければその場に理由）・複製（作成画面を開く）
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyLanguage } from '@/shared/i18n';
import { notifyInfo } from '@/shared/ui';
import { assignedChannelRole } from '@/shared/lib/channelRoles';
import type { Agent, Channel } from '@/shared/types/domain';
import { agentsApi } from '../../../api';
import { draftFromAgent, newDraft, type AgentDraft } from '../../../model/draft';
import type { DraftUpdate } from '../../../model/draftTypes';
import { agentFixture, BACKENDS, TEMPLATES } from '../../../model/fixtures.test-support';
import { RECIPE_FORMAT } from '../../../model/recipe';
import { useAgentsStore } from '../../../store';
import { RecipeActions } from './RecipeActions';

vi.mock('@/shared/ui', async (original) => ({
  ...(await original<typeof import('@/shared/ui')>()),
  notifyInfo: vi.fn(),
}));

interface HarnessProps {
  initial: AgentDraft;
  agent?: Agent | null;
  channel?: Pick<Channel, 'roles' | 'memberIds'> | null;
}

function Harness({ initial, agent = null, channel }: HarnessProps) {
  const [draft, setDraft] = useState(initial);
  const update: DraftUpdate = (key, value) => setDraft((current) => ({ ...current, [key]: value }));
  return (
    <>
      <RecipeActions draft={draft} update={update} agent={agent} channel={channel} />
      <output data-testid="draft">{JSON.stringify(draft)}</output>
    </>
  );
}

const blank = (): AgentDraft => ({ ...newDraft(TEMPLATES[0], BACKENDS, 0), name: '' });
const current = (): AgentDraft => JSON.parse(screen.getByTestId('draft').textContent ?? '{}') as AgentDraft;

/** 操作したあと、届いた答えを画面に反映し終えるまで待つ */
const settle = (work: () => unknown) =>
  act(() => {
    work();
    return Promise.resolve();
  });

function choose(text: string) {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('ファイルの入力がありません');
  const file = new File([text], 'luna.guild-persona.json', { type: 'application/json' });
  fireEvent.change(input, { target: { files: [file] } });
}

const recipeText = JSON.stringify({
  format: RECIPE_FORMAT,
  name: 'ルナ',
  avatar: '🌙',
  color: '#7ca2f6',
  frame: 'custom:elsewhere',
  role: '調べもの',
  expertise: '設計',
  personality: '好奇心旺盛',
  tone: 'フランクな丁寧語',
  voice: { styles: [] },
  persona: { address: { firstPerson: 'ボク' }, intensity: 'rich' },
});

beforeEach(() => applyLanguage('ja'));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(notifyInfo).mockClear();
});

describe('RecipeActions', () => {
  it('読み込んだレシピを下書きに当てはめる（この端末にない枠は外す）', async () => {
    render(<Harness initial={blank()} />);
    choose(recipeText);
    await waitFor(() => expect(current().tone).toBe('フランクな丁寧語'));
    expect(current()).toMatchObject({ name: 'ルナ', avatar: '🌙', color: '#7ca2f6', frame: '', role: '調べもの' });
    expect(current().persona.address.firstPerson).toBe('ボク');
    expect(current().persona.intensity).toBe('rich');
    expect(notifyInfo).toHaveBeenCalledWith('「ルナ」のレシピを当てはめました。保存すると確定します。');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('読めないファイルは当てはめず、その場に理由を出す', async () => {
    render(<Harness initial={blank()} />);
    choose('{ "format": ');
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'JSON として読めないファイルです。.guild-persona.json のファイルを選んでください。',
    );
    choose(JSON.stringify({ format: 'something-else' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('AIギルドの人格レシピではありません'));
    choose(JSON.stringify({ ...JSON.parse(recipeText), color: 'red', persona: { axes: { empathy: 'x' } } }));
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        '個人色・人格の設定の値が正しくないため、読み込めませんでした。書き出し直したレシピを選んでください。',
      ),
    );
    expect(current().tone).toBe(blank().tone);
    expect(notifyInfo).not.toHaveBeenCalled();
  });

  it('書き出しは保存先を尋ね、保存したパスを知らせる（取り消したら何も言わない）', async () => {
    const exportTextFile = vi
      .spyOn(agentsApi, 'exportTextFile')
      .mockResolvedValue('C:/recipes/ルナ.guild-persona.json');
    render(<Harness initial={{ ...blank(), name: 'ルナ', tone: '丁寧' }} />);
    await settle(() => fireEvent.click(screen.getByRole('button', { name: 'レシピを書き出す' })));
    expect(exportTextFile).toHaveBeenCalledWith('ルナ.guild-persona.json', expect.stringContaining(RECIPE_FORMAT));
    const written = JSON.parse(exportTextFile.mock.calls[0]?.[1] ?? '{}') as Record<string, unknown>;
    expect(written).toMatchObject({ name: 'ルナ', tone: '丁寧' });
    expect(written).not.toHaveProperty('backend');
    expect(notifyInfo).toHaveBeenCalledWith('レシピを書き出しました: C:/recipes/ルナ.guild-persona.json');

    vi.mocked(notifyInfo).mockClear();
    exportTextFile.mockResolvedValue(null);
    await settle(() => fireEvent.click(screen.getByRole('button', { name: 'レシピを書き出す' })));
    expect(notifyInfo).not.toHaveBeenCalled();
  });

  it('読み込めないレシピになる入力は、書き出す前に直してもらう', async () => {
    const exportTextFile = vi.spyOn(agentsApi, 'exportTextFile');
    const initial = blank();
    render(<Harness initial={{ ...initial, persona: { ...initial.persona, instructions: 'あ'.repeat(4001) } }} />);
    await settle(() => fireEvent.click(screen.getByRole('button', { name: 'レシピを書き出す' })));
    expect(screen.getByRole('alert').textContent).toBe('個別の仕事ルールを直すと、レシピを書き出せます。');
    expect(exportTextFile).not.toHaveBeenCalled();
  });

  it('複製は保存済みのときだけ出し、コピーの名前で作成画面を開く', () => {
    const agent = agentFixture({ name: 'ルナ', tone: '丁寧' });
    useAgentsStore.setState({ agents: [agent], templates: TEMPLATES, editor: { mode: 'edit', agentId: agent.id } });
    const view = render(<Harness initial={blank()} />);
    expect(screen.queryByRole('button', { name: '複製' })).toBeNull();
    view.unmount();

    render(<Harness initial={draftFromAgent(agent, BACKENDS)} agent={agent} />);
    fireEvent.click(screen.getByRole('button', { name: '複製' }));
    const { editor } = useAgentsStore.getState();
    expect(editor).toMatchObject({
      mode: 'create',
      copy: { recipe: { name: 'ルナのコピー', tone: '丁寧', avatar: '🌱' } },
    });
    expect(notifyInfo).toHaveBeenCalledWith(
      'ルナの複製を下書きにしました。保存すると、新しいエージェントとして加わります。',
    );
  });

  it('複製の役割は今のチャンネルでの役割にし、役割なし・メンバーでない・チャンネルなしは保存されたタグから選ぶ', () => {
    const agent = agentFixture({ name: 'ルナ', tags: ['作業者'] });
    const roomWith = (role: 'role-expert' | null, memberIds = [agent.id]) => ({
      memberIds,
      roles: [assignedChannelRole(TEMPLATES, agent.id, role)],
    });
    const cases = [
      [roomWith('role-expert'), 'expert'],
      [roomWith(null), 'worker'],
      [roomWith('role-expert', []), 'worker'],
      [null, 'worker'],
    ] as const;
    for (const [channel, templateId] of cases) {
      useAgentsStore.setState({ agents: [agent], templates: TEMPLATES, editor: { mode: 'edit', agentId: agent.id } });
      const view = render(<Harness initial={draftFromAgent(agent, BACKENDS)} agent={agent} channel={channel} />);
      fireEvent.click(screen.getByRole('button', { name: '複製' }));
      expect(useAgentsStore.getState().editor).toMatchObject({ mode: 'create', templateId });
      view.unmount();
    }
  });
});
