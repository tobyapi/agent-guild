// チャンネルごとの役割（案C）。Rust の agent/role_card.rs・agent/behavior.rs と同じ規則を UI とモックで使う。
// 役割は役割カード（role-manager など）を持つことで決まる。肩書き（タグ）はただの札で、新しいチャンネルでの既定にだけ使う。
import type { Agent, AgentTemplate, Channel, ChannelRole, RoleName } from '@/shared/types/domain';
import { permissionRole } from './permissionPolicy';

/** サイドバーの区分の順（役割なしは最後に別に置く） */
export const ROLE_NAMES: readonly RoleName[] = ['role-manager', 'role-worker', 'role-expert', 'role-ideator'];

const PREFIX = 'role-';

/** 役割の名前を役割カードの名前にそろえる。古い行の役割表の id（"manager"）も読み替える。知らない名前は null */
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

/** 担当が役割表の書き出しのままか（どの役割・どの言語でも。Rust の is_default_role_text と同じ） */
function isDefaultRoleText(templates: readonly AgentTemplate[], text: string): boolean {
  const trimmed = text.trim();
  return templates.some((template) => template.roleTexts.includes(trimmed));
}

/** 見せる担当。役割表の書き出しのままなら、そのチャンネルでの役割の文に替える（役割なしは空。Rust の role_text_in と同じ） */
export function roleTextIn(
  channel: Pick<Channel, 'roles'> | null,
  agent: Pick<Agent, 'id' | 'tags' | 'role'>,
  templates: readonly AgentTemplate[],
): string {
  if (!isDefaultRoleText(templates, agent.role)) return agent.role;
  const role = roleNameIn(channel, agent, templates);
  return role === null ? '' : (templateOfRole(templates, role)?.defaults.role ?? '');
}

/**
 * 役割なしなのに全部オフでない行（版14 の移行で、役割表にない肩書きの人へ前のスイッチをそのまま写した行）。
 * 区分は「役割なし」に入るが、名前なしの発言にも返事することがある。もう一度「役割なし」へ落とすと全部オフになる
 */
export function keepsOldSwitches(channel: Pick<Channel, 'roles'> | null, agentId: string): boolean {
  const row = channel?.roles.find((candidate) => candidate.agentId === agentId);
  if (!row || normalizeRoleName(row.role) !== null) return false;
  return row.unmentioned !== 'ignore' || row.consultable || row.canDelegate || row.notify;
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

/** そのチャンネルでのスイッチ。行がなければ新しく作った人の行と同じ、先頭タグの役割の既定（役割表にない先頭タグは全部オフ） */
export function behaviorIn(
  channel: Pick<Channel, 'roles'>,
  agent: Agent,
  templates: readonly AgentTemplate[],
): Pick<ChannelRole, 'unmentioned' | 'consultable' | 'canDelegate'> {
  return channel.roles.find((row) => row.agentId === agent.id) ?? newChannelRole(templates, agent);
}
