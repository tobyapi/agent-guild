// 区分: サイドバーは今のチャンネルでの役割ごと（案C 段3）、メンバーパネルは先頭のタグごと（docs/design.md §2）。
import { keepsOldSwitches, ROLE_NAMES, roleNameIn, templateOfRole } from '@/shared/lib/channelRoles';
import { currentLanguage } from '@/shared/i18n';
import type { Agent, AgentTemplate, Channel, RoleName, TemplateAccent } from '@/shared/types/domain';
import { tBrain } from '../i18n/brain';
import { tRoles } from '../i18n/roles';
import { primaryTag, tagKey, templateOfTag } from './accent';

/** タグなしの区分の見出し（いまの言語） */
export function untaggedLabel(): string {
  return tBrain('untagged');
}

export interface TagGroup {
  /** 区分のキー（正規化した先頭のタグ。タグなしは null） */
  key: string | null;
  /** 見出し。テンプレートの区分はテンプレートの先頭のタグ、ほかは最初に見つかった表記 */
  label: string;
  accent: TemplateAccent;
  /** この区分のタグを先頭に持つテンプレート（「＋」で作成するときに使う） */
  template: AgentTemplate | null;
  /** 作成順。空の区分は返さない */
  agents: Agent[];
}

/** エージェントのいる区分だけを、テンプレートの順 → ほかのタグはいまの言語の照合順（日本語なら五十音）→ タグなし の順に返す。エージェントは作成順のまま */
export function groupByPrimaryTag(agents: readonly Agent[], templates: readonly AgentTemplate[]): TagGroup[] {
  const groups = new Map<string, TagGroup>();
  for (const template of templates) {
    const head = template.defaults.tags[0];
    if (head === undefined || groups.has(tagKey(head))) continue;
    groups.set(tagKey(head), { key: tagKey(head), label: head, accent: template.accent, template, agents: [] });
  }
  const collator = new Intl.Collator(currentLanguage());
  const templateCount = groups.size;
  const untagged: Agent[] = [];
  for (const agent of agents) {
    const tag = primaryTag(agent);
    if (tag === null) {
      untagged.push(agent);
      continue;
    }
    // 役割のタグはどの言語の表記でもその役割の区分へ。テンプレートに一致しないタグは中立の色
    const key = tagKey(templateOfTag(templates, tag)?.defaults.tags[0] ?? tag);
    const group = groups.get(key) ?? { key, label: tag, accent: null, template: null, agents: [] };
    group.agents.push(agent);
    groups.set(key, group);
  }
  const all = [...groups.values()];
  const [templateGroups, tagGroups] = [all.slice(0, templateCount), all.slice(templateCount)];
  const ordered = [
    ...templateGroups.filter((group) => group.agents.length > 0),
    ...tagGroups.sort((a, b) => collator.compare(a.label, b.label)),
  ];
  if (untagged.length === 0) return ordered;
  return [...ordered, { key: null, label: untaggedLabel(), accent: null, template: null, agents: untagged }];
}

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
  /** 役割なしの区分で、前のスイッチのままの人（keepsOldSwitches）。同じ区分へ落としても全部オフにする */
  oldSwitches: Set<string>;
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
      oldSwitches: new Set<string>(),
    };
  });
  for (const agent of agents) {
    const role = roleNameIn(channel, agent, templates);
    const group = groups.find((candidate) => candidate.role === role) ?? groups[groups.length - 1];
    group?.agents.push(agent);
    if (group?.role === null && keepsOldSwitches(channel, agent.id)) group.oldSwitches.add(agent.id);
  }
  return groups;
}

/** 隣の区分の役割（step は -1 で上、+1 で下）。端より先は undefined */
export function neighborRole(role: RoleName | null, step: -1 | 1): RoleName | null | undefined {
  const index = ROLE_ORDER.indexOf(role) + step;
  return index >= 0 && index < ROLE_ORDER.length ? ROLE_ORDER[index] : undefined;
}
