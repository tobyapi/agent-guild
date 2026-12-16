import type { PermissionKey, PermissionRule, Permissions } from '../../protocol.ts';
import { brokenRule, declaredRules, type ExplainedRule } from '../types.ts';
import { t } from './texts/index.ts';

// 理由は画面に出るので、使うときの言語で作る
const writeRule = (): ExplainedRule => ({ when: 'writeAnywhere', requires: ['writeFiles'], reason: t('ruleWrite') });
// Bash は Claude Code の sandbox で囲うが、コマンドは作業場所の外も読める（読み取りを作業場所に絞れない）。
// そのため、作業場所の外も含めた読み取りを許した役割にだけ使わせる。Bash を渡す条件（sandbox.ts の offersBash:
// コマンドと読み取り）より厳しく、この規則を満たせば offersBash も満たす。
const commandRule = (): ExplainedRule => ({
  when: 'runCommands',
  requires: ['readFiles', 'readAnywhere'],
  reason: t('ruleCommand'),
});
const rules = (): readonly ExplainedRule[] => [writeRule(), commandRule()];

/**
 * 申告する権限の規則（BackendInfo.permissionRules）。コマンドが使えるかどうかは capabilities（Windows では使えない）で、
 * コマンドに要る許可（読み取りと作業場所の外の読み取り）はこの規則で申告する。
 */
export function permissionRules(): PermissionRule[] {
  return declaredRules(rules());
}

// 外への書き込みは、同じ道具で外のファイルを読める場合がある。スイッチで運用する場合は両方の許可が必要。
export const STRICT_PERMISSION_RULES: PermissionRule[] = [
  { when: 'readAnywhere', requires: ['readFiles'] },
  { when: 'writeFiles', requires: ['readFiles'] },
  { when: 'writeAnywhere', requires: ['readAnywhere'] },
];

/** Claude で守れない権限の組み合わせなら、その理由 */
export function unenforceableReason(permissions: Permissions): string | null {
  return brokenRule(rules(), permissions)?.reason ?? null;
}

/**
 * 持ち出しの危険がある組（BackendInfo.leakRisks）。作業場所の外にも書けるなら読み取りもどこでもでき（fileAccessPolicy）、
 * Web 閲覧は URL に情報を入れて外へ送れる。
 */
export const LEAK_RISKS: readonly (readonly PermissionKey[])[] = [
  ['readFiles', 'writeAnywhere', 'webFetch'],
  ['readFiles', 'readAnywhere', 'webFetch'],
];
