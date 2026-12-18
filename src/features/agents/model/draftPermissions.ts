// 編集中の下書きの権限: 1つずつの切り替えと、画面に出す値の解決。純粋な関数。
import { rolePermissions } from '@/shared/lib/permissionPolicy';
import { PERMISSION_ORDER } from '@/shared/lib/permissions';
import type { Agent, AgentTemplate, PermissionKey } from '@/shared/types/domain';
import type { AgentDraft } from './draftTypes';

/** 権限を1つ切り替え、利用者が明示した権限として覚える */
export function withPermission(draft: AgentDraft, key: PermissionKey, checked: boolean): AgentDraft {
  return {
    ...draft,
    permissions: { ...draft.permissions, [key]: checked },
    explicitPermissions: PERMISSION_ORDER.filter((item) => item === key || draft.explicitPermissions.includes(item)),
  };
}

/**
 * 画面に出す権限。作成中は、明示した権限がなければ役割の既定に合わせる。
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
  return draft.explicitPermissions.length > 0
    ? draft
    : { ...draft, permissions: rolePermissions(templates, draft.tags) };
}
