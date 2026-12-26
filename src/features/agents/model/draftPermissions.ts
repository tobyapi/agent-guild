// 編集中の下書きの権限: 1つずつの切り替えと、画面に出す値の解決。純粋な関数。
import { rolePermissions } from '@/shared/lib/permissionPolicy';
import { effectivePermissions, PERMISSION_ORDER } from '@/shared/lib/permissions';
import type { Agent, AgentTemplate, PermissionKey, Permissions } from '@/shared/types/domain';
import { withoutBashConsent } from './backendOptions';
import type { AgentDraft } from './draftTypes';

/**
 * 権限を1つ切り替え、利用者が明示した権限として覚える。「コマンドを実行」を切り替えたら隔離なし実行の同意も外す
 * （オフにすると同意も消え、オンに戻しても同意し直すまでオフのまま）
 */
export function withPermission(draft: AgentDraft, key: PermissionKey, checked: boolean): AgentDraft {
  return {
    ...(key === 'runCommands' ? withoutBashConsent(draft) : draft),
    permissions: { ...draft.permissions, [key]: checked },
    explicitPermissions: PERMISSION_ORDER.filter((item) => item === key || draft.explicitPermissions.includes(item)),
    permissionsEdited: true,
  };
}

/** 作成中に、選んでいる役割の初期値へ戻す（複製の元の範囲も外す。その役割がコマンドを許さなければ、隔離なし実行の同意も外す） */
export function withRolePermissions(draft: AgentDraft, templates: readonly AgentTemplate[]): AgentDraft {
  const permissions = rolePermissions(templates, draft.tags);
  const base = permissions.runCommands ? draft : withoutBashConsent(draft);
  return { ...base, permissions, explicitPermissions: [], permissionsEdited: false, permissionLimit: null };
}

function withinLimit(permissions: Permissions, limit: Permissions | null): Permissions {
  return limit ? effectivePermissions(permissions, limit) : permissions;
}

/** 作成中に、初期値が initial の役割で残る権限。この画面でスイッチを操作していれば変えず、複製なら元の人の範囲に絞る */
export function permissionsInRole(draft: AgentDraft, initial: Permissions): Permissions {
  return draft.permissionsEdited ? draft.permissions : withinLimit(initial, draft.permissionLimit);
}

/**
 * 画面に出す権限。作成中は、選んでいる役割で残る権限（permissionsInRole）に合わせる。
 * 編集中は、保存済みの旧形式の権限をそのまま保っているかを legacyPermissions に記す
 */
export function resolvePermissions(
  draft: AgentDraft,
  agent: Agent | null,
  templates: readonly AgentTemplate[],
): AgentDraft {
  if (agent) {
    const legacyPermissions =
      agent.legacyPermissions === true &&
      agent.backend === draft.backend &&
      draft.explicitPermissions.length === 0 &&
      PERMISSION_ORDER.every((key) => agent.permissions[key] === draft.permissions[key]);
    return draft.legacyPermissions === legacyPermissions ? draft : { ...draft, legacyPermissions };
  }
  return { ...draft, permissions: permissionsInRole(draft, rolePermissions(templates, draft.tags)) };
}
