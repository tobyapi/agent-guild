// Claude で単独では守れない操作の規則と、コマンドの渡し方。
// Claude Code の環境には認証情報が必要なので、内蔵の Bash はどの役割にも渡さない。コマンドは共通の隔離
// （command-sandbox.ts）が使える PC でだけ、秘密を除いた環境で動くアプリ側の道具（command.ts）として渡す。

import { commandSandboxReady } from '../command-sandbox.ts';
import type { PermissionKey, PermissionRule, Permissions } from '../../protocol.ts';
import { brokenRule, declaredRules, type ExplainedRule } from '../types.ts';
import { t } from './texts/index.ts';

// 理由は画面に出るので、使うときの言語で作る
const writeRule = (): ExplainedRule => ({ when: 'writeAnywhere', requires: ['writeFiles'], reason: t('ruleWrite') });
const rules = (): readonly ExplainedRule[] => [writeRule()];

/** 申告する権限の規則（BackendInfo.permissionRules）。コマンドの可否は capabilities で申告する。 */
export function permissionRules(): PermissionRule[] {
  return declaredRules(rules());
}

// 外への書き込みは、同じ道具で外のファイルを読める場合がある。スイッチで運用する場合は両方の許可が必要。
export const STRICT_PERMISSION_RULES: PermissionRule[] = [
  { when: 'readAnywhere', requires: ['readFiles'] },
  { when: 'writeFiles', requires: ['readFiles'] },
  { when: 'writeAnywhere', requires: ['readAnywhere'] },
  { when: 'runCommands', requires: ['readFiles'] },
];

/** Claude で守れない権限の組み合わせなら、その理由 */
export function unenforceableReason(
  permissions: Permissions,
  sandboxed: boolean = commandSandboxReady(),
): string | null {
  if (permissions.runCommands && !sandboxed) return t('ruleCommandSandbox');
  return brokenRule(rules(), permissions)?.reason ?? null;
}

/** コマンドの渡し方: sandbox は隔離の中で動くアプリ側の道具、none は渡さない */
export type CommandMode = 'sandbox' | 'none';

export function commandMode(permissions: Permissions, sandboxed: boolean = commandSandboxReady()): CommandMode {
  return permissions.runCommands && sandboxed ? 'sandbox' : 'none';
}

/**
 * 持ち出しの危険がある組（BackendInfo.leakRisks）。作業場所の外にも書けるなら読み取りもどこでもでき（fileAccessPolicy）、
 * Web 閲覧は URL に情報を入れて外へ送れる。隔離の中のコマンドは通信できないので、この組には入らない。
 */
export const LEAK_RISKS: readonly (readonly PermissionKey[])[] = [
  ['readFiles', 'writeAnywhere', 'webFetch'],
  ['readFiles', 'readAnywhere', 'webFetch'],
];
