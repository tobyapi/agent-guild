// エージェントとテンプレート（Snapshot.agents / templates）と、編集ダイアログの対象。
import { create } from 'zustand';
import { currentProfile } from '@/features/profile';
import { permissionRole } from '@/shared/lib/permissionPolicy';
import { templateOfRole } from '@/shared/lib/channelRoles';
import type { Agent, AgentInput, AgentTemplate, RoleName } from '@/shared/types/domain';
import { agentsApi } from './api';
import { tRecipe } from './i18n/recipe';
import type { PermissionSource } from './model/draft';
import type { AgentDraft } from './model/draftTypes';
import { recipeFromDraft, type PersonaRecipe, type RecipeSource } from './model/recipe';
import { copyName } from './model/recipeCopy';

/** 作成の下書きに target.recipe を当てはめるとき（hooks/useAgentDraft の initialDraft）に使う */
export { applyRecipe } from './model/recipe';

/**
 * 作成はテンプレートを選んだ状態で始める（null は先頭のもの。複製では役割なし）。
 * copy は複製から来たときの、下書きに当てはめる人格レシピと、権限の範囲にする元の人の権限
 */
export type EditorTarget =
  | { mode: 'create'; templateId: string | null; copy?: { recipe: PersonaRecipe; source: PermissionSource } }
  | { mode: 'edit'; agentId: string };

interface AgentsStoreState {
  /** 削除済み（deletedAt あり）も含む。過去の発言の作者表示に使う */
  agents: Agent[];
  templates: AgentTemplate[];
  /** いまは無い役割の担当の書き出し（Snapshot.retiredRoleTexts） */
  retiredRoleTexts: string[];
  editor: EditorTarget | null;
}

export const useAgentsStore = create<AgentsStoreState>()(() => ({
  agents: [],
  templates: [],
  retiredRoleTexts: [],
  editor: null,
}));

/** 削除済みも含む全員をいま読む（フックの外で、押した時点の状態を確かめるとき） */
export function getAllAgents(): Agent[] {
  return useAgentsStore.getState().agents;
}

function isEditable(editor: EditorTarget | null, agents: readonly Agent[]): boolean {
  if (editor?.mode !== 'edit') return true;
  return agents.some((agent) => agent.id === editor.agentId && agent.deletedAt === null);
}

/** スナップショットを反映する。編集中のエージェントが消えていたらダイアログを閉じる */
export function applyAgentsSnapshot(
  agents: Agent[],
  templates: AgentTemplate[],
  retiredRoleTexts: string[] = [],
): void {
  useAgentsStore.setState((state) => ({
    agents,
    templates,
    retiredRoleTexts,
    editor: isEditable(state.editor, agents) ? state.editor : null,
  }));
}

export function openAgentCreator(templateId: string | null): void {
  useAgentsStore.setState({ editor: { mode: 'create', templateId } });
}

/** 複製の元（保存済みのエージェントでも、編集中の下書きでもよい） */
export type DuplicateSource = RecipeSource & PermissionSource & Pick<AgentDraft, 'tags'>;

/**
 * 複製: 元の人格と見た目を当てはめた作成画面を開く。名前は「〜のコピー」（使われていない名前）。
 * 役割は今のチャンネルでの元の人の役割（role）にし、なければ（役割なし・メンバーでない・チャンネルが分からない）
 * 元の先頭のタグから選ぶ。それでも決まらなければ役割なしで始める（使わなくなった自由なタグは引き継がない）。
 * AI・権限・振る舞いはその役割の既定にし、権限は元の人も持つものだけにする。
 * この端末の中の複製なので、画像のアバターも引き継ぐ。開いた下書きの名前を返す
 */
export function openAgentDuplicate(source: DuplicateSource, role: RoleName | null = null): string {
  const { agents, templates } = useAgentsStore.getState();
  const taken = [
    ...agents.filter((agent) => agent.deletedAt === null).map((agent) => agent.name),
    currentProfile().name,
  ];
  const name = copyName(source.name, taken, { first: tRecipe('copyName'), numbered: tRecipe('copyNameNumbered') });
  const avatar = source.avatar.trim();
  const recipe: PersonaRecipe = { ...recipeFromDraft(source), name, ...(avatar ? { avatar } : {}) };
  const template = (role && templateOfRole(templates, role)) || permissionRole(templates, source.tags);
  const { permissions, explicitPermissions } = source;
  const copy = { recipe, source: { permissions, explicitPermissions } };
  useAgentsStore.setState({ editor: { mode: 'create', templateId: template?.id ?? null, copy } });
  return name;
}

export function openAgentEditor(agentId: string): void {
  useAgentsStore.setState({ editor: { mode: 'edit', agentId } });
}

export function closeAgentEditor(): void {
  useAgentsStore.setState({ editor: null });
}

function upsert(agent: Agent): void {
  useAgentsStore.setState((state) => ({
    agents: state.agents.some((candidate) => candidate.id === agent.id)
      ? state.agents.map((candidate) => (candidate.id === agent.id ? agent : candidate))
      : [...state.agents, agent],
  }));
}

export async function createAgent(input: AgentInput): Promise<Agent> {
  const agent = await agentsApi.create(input);
  upsert(agent);
  return agent;
}

export async function updateAgent(id: string, input: AgentInput): Promise<Agent> {
  const agent = await agentsApi.update(id, input);
  upsert(agent);
  return agent;
}

/** 論理削除。一覧からはすぐに消し、確かな値は state-changed のスナップショットで届く */
export async function deleteAgent(id: string): Promise<void> {
  await agentsApi.remove(id);
  useAgentsStore.setState((state) => ({
    agents: state.agents.map((agent) => (agent.id === id ? { ...agent, deletedAt: Date.now() } : agent)),
    editor: null,
  }));
}

export async function runAutonomous(agentId: string): Promise<void> {
  await agentsApi.runAutonomous(agentId);
}

export async function openAgentWorkspace(agentId: string): Promise<void> {
  await agentsApi.openWorkspace(agentId);
}
