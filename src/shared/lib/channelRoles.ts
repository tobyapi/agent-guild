// チャンネルごとの役割（案C）。Rust の agent/role_card.rs・agent/behavior.rs と同じ規則を UI とモックで使う。
// 役割は役割カード（role-manager など）を持つことで決まる。肩書き（タグ）はただの札で、新しいチャンネルでの既定にだけ使う。
import type { Agent, AgentTemplate, Channel, ChannelRole, RoleName } from '@/shared/types/domain';
import { permissionRole } from './permissionPolicy';

/** サイドバーの区分の順（役割なしは最後に別に置く） */
export const ROLE_NAMES: readonly RoleName[] = ['role-manager', 'role-worker', 'role-expert'];

const PREFIX = 'role-';

/** 役割の名前を役割カードの名前にそろえる。古い行の役割表の id（"manager"）も読み替える。知らない名前（いまは無い発案者など）は null */
export function normalizeRoleName(role: string | null): RoleName | null {
  if (role === null) return null;
  const trimmed = role.trim();
  const name = trimmed.startsWith(PREFIX) ? trimmed : `${PREFIX}${trimmed}`;
  return ROLE_NAMES.find((candidate) => candidate === name) ?? null;
}

/** 役割カードに対応する役割表（テンプレート） */
export function templateOfRole(templates: readonly AgentTemplate[], role: RoleName): AgentTemplate | undefined {
  return templates.find((template) => `${PREFIX}${template.id}` === role);
}

/** 先頭タグから決まる既定の役割（行のないチャンネルと、新しいチャンネルの初期値） */
export function defaultRoleName(templates: readonly AgentTemplate[], agent: Pick<Agent, 'tags'>): RoleName | null {
  const template = permissionRole(templates, agent.tags);
  return template ? normalizeRoleName(template.id) : null;
}

/** そのチャンネルでの役割。行があれば行の役割（null は役割なし）、なければ本人の既定 */
export function roleNameIn(
  channel: Pick<Channel, 'roles'> | null,
  agent: Pick<Agent, 'id' | 'tags'>,
  templates: readonly AgentTemplate[],
): RoleName | null {
  const row = channel?.roles.find((candidate) => candidate.agentId === agent.id);
  return row ? normalizeRoleName(row.role) : defaultRoleName(templates, agent);
}

/** 役割表の書き出し: いまの役割と、いまは無い役割（Snapshot.retiredRoleTexts）の担当の文 */
export interface RoleTextTable {
  templates: readonly AgentTemplate[];
  retiredRoleTexts: readonly string[];
}

/** 担当が役割表の書き出しのままか（いまは無い役割も含む、どの役割・どの言語でも。Rust の is_default_role_text と同じ） */
function isDefaultRoleText({ templates, retiredRoleTexts }: RoleTextTable, text: string): boolean {
  const trimmed = text.trim();
  return retiredRoleTexts.includes(trimmed) || templates.some((template) => template.roleTexts.includes(trimmed));
}

/** 見せる担当。役割表の書き出しのままなら、そのチャンネルでの役割の文に替える（役割なしは空。Rust の role_text_in と同じ） */
export function roleTextIn(
  channel: Pick<Channel, 'roles'> | null,
  agent: Pick<Agent, 'id' | 'tags' | 'role'>,
  table: RoleTextTable,
): string {
  if (!isDefaultRoleText(table, agent.role)) return agent.role;
  const { templates } = table;
  const role = roleNameIn(channel, agent, templates);
  return role === null ? '' : (templateOfRole(templates, role)?.defaults.role ?? '');
}

/** 通知できる役割（Rust の役割表の can_notify。いまはマネージャーだけ） */
function canNotify(role: RoleName): boolean {
  return role === 'role-manager';
}

/** 役割を当てたときの行: スイッチは役割表の既定。null（役割なし）は全部オフ（名前を呼ばれたときだけ返事する） */
export function assignedChannelRole(
  templates: readonly AgentTemplate[],
  agentId: string,
  role: RoleName | null,
): ChannelRole {
  const template = role === null ? undefined : templateOfRole(templates, role);
  if (role === null || template === undefined)
    return { agentId, role: null, unmentioned: 'ignore', consultable: false, canDelegate: false, notify: false };
  const { unmentioned, consultable, canDelegate } = template.defaults;
  return { agentId, role, unmentioned, consultable, canDelegate, notify: canNotify(role) };
}

/** 新しく作った人の行（全チャンネルに入れる）: 先頭タグの役割と、その役割の既定。役割表にない先頭タグは役割なし */
export function newChannelRole(templates: readonly AgentTemplate[], agent: Pick<Agent, 'id' | 'tags'>): ChannelRole {
  return assignedChannelRole(templates, agent.id, defaultRoleName(templates, agent));
}

/** 本人の保存値から作る行（最初のロビー。Rust の default_channel_role と同じ） */
export function defaultChannelRole(templates: readonly AgentTemplate[], agent: Agent): ChannelRole {
  const role = defaultRoleName(templates, agent);
  return {
    agentId: agent.id,
    role,
    unmentioned: agent.unmentioned,
    consultable: agent.consultable,
    canDelegate: agent.canDelegate,
    notify: role !== null && canNotify(role),
  };
}

/** そのチャンネルでのスイッチ: 役割の既定（役割なしは全部オフ）。行のスイッチの保存値は読まない（Rust の behavior_in と同じ） */
export function behaviorIn(
  channel: Pick<Channel, 'roles'>,
  agent: Agent,
  templates: readonly AgentTemplate[],
): Pick<ChannelRole, 'unmentioned' | 'consultable' | 'canDelegate'> {
  return assignedChannelRole(templates, agent.id, roleNameIn(channel, agent, templates));
}
