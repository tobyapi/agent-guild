// 区分: サイドバーは今のチャンネルでの役割ごと（案C 段3）。保存されたタグは、行のないときの既定にだけ使う
import { ROLE_NAMES, roleNameIn, templateOfRole } from '@/shared/lib/channelRoles';
import type { Agent, AgentTemplate, Channel, RoleName, TemplateAccent } from '@/shared/types/domain';
import { tRoles } from '../i18n/roles';

export interface RoleGroup {
  /** 役割カードの名前。null は役割なし */
  role: RoleName | null;
  /** 見出し（役割表の表示名。役割なしはいまの言語の「役割なし」） */
  label: string;
  accent: TemplateAccent;
  /** その役割の役割表（「＋」で作成するときに使う）。役割なしは null */
  template: AgentTemplate | null;
  /** 作成順 */
  agents: Agent[];
}

/** 区分の並び（キーボードで隣の区分へ移るときにも使う） */
const ROLE_ORDER: ReadonlyArray<RoleName | null> = [...ROLE_NAMES, null];

/**
 * サイドバーの区分: 今のチャンネルでの役割（channel.roles の行。行がなければ先頭タグからの既定）ごと。
 * ドラッグの落とし先になるので、空の区分も含めて「マネージャー → 作業者 → 専門家 → 発案者 → 役割なし」の5つを必ず返す
 */
export function groupByRole(
  agents: readonly Agent[],
  channel: Pick<Channel, 'roles'> | null,
  templates: readonly AgentTemplate[],
): RoleGroup[] {
  const groups: RoleGroup[] = ROLE_ORDER.map((role) => {
    const template = role === null ? null : (templateOfRole(templates, role) ?? null);
    return {
      role,
      label: template?.label ?? (role === null ? tRoles('noRole') : role),
      accent: template?.accent ?? null,
      template,
      agents: [],
    };
  });
  for (const agent of agents) {
    const role = roleNameIn(channel, agent, templates);
    const group = groups.find((candidate) => candidate.role === role) ?? groups[groups.length - 1];
    group?.agents.push(agent);
  }
  return groups;
}

/** 隣の区分の役割（step は -1 で上、+1 で下）。端より先は undefined */
export function neighborRole(role: RoleName | null, step: -1 | 1): RoleName | null | undefined {
  const index = ROLE_ORDER.indexOf(role) + step;
  return index >= 0 && index < ROLE_ORDER.length ? ROLE_ORDER[index] : undefined;
}
