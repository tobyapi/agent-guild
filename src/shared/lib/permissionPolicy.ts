// 作成時の初期権限と、バックエンドで使用できる操作の判定。
// Rust の agent/permission_policy.rs と同じ規則を UI とモックで使う。
import type { AgentTemplate, BackendInfo, PermissionKey, Permissions } from '@/shared/types/domain';
import { t } from './i18n';
import { normalizeName } from './names';
import { effectivePermissions, PERMISSION_ORDER, quotedPermissions } from './permissions';

export function permissionRole(
  templates: readonly AgentTemplate[],
  tags: readonly string[],
): AgentTemplate | undefined {
  const head = normalizeName(tags[0] ?? '');
  // どの言語の表示名のタグでも同じ役割（作成したときの言語のタグが保存されている）
  return templates.find((template) => template.roleTags.some((tag) => normalizeName(tag) === head));
}

/** 役割未設定は参照とスキルだけ。独自タグを作業者として扱わない。 */
export function rolePermissions(templates: readonly AgentTemplate[], tags: readonly string[]): Permissions {
  return {
    ...(permissionRole(templates, tags)?.defaults.permissions ?? {
      webSearch: false,
      webFetch: false,
      readFiles: true,
      readAnywhere: false,
      writeFiles: false,
      writeAnywhere: false,
      runCommands: false,
      skills: true,
    }),
  };
}

/** エージェントの権限のうち、そのバックエンドで使える操作。許可範囲を広げず、道具がない操作と、単独では守れない操作を取り除く。 */
export function supportedPermissions(
  permissions: Permissions,
  backend: BackendInfo | undefined,
  legacy = false,
  options: Readonly<Record<string, unknown>> = {},
): Permissions {
  const effective = effectivePermissions(permissions, backend?.capabilities);
  if (!backend) return effective;
  applyOptionLimits(effective, backend, options);
  const rules = legacy
    ? backend.permissionRules
    : [...backend.permissionRules, ...(backend.strictPermissionRules ?? [])];
  let changed = true;
  while (changed) {
    changed = false;
    for (const rule of rules) {
      if (effective[rule.when] && rule.requires.some((key) => !effective[key])) {
        effective[rule.when] = false;
        changed = true;
      }
    }
  }
  return effective;
}

function applyOptionLimits(effective: Permissions, backend: BackendInfo, options: Readonly<Record<string, unknown>>) {
  if (needsSearchProvider(backend, options)) effective.webSearch = false;
  if (!hasBashConsent(backend, options)) effective.runCommands = false;
}

export const WINDOWS_BASH_OPTION = 'windowsUnsandboxedBash';

/** Windows の Claude だけがこの設定を申告する。 */
export function windowsBashOption(backend: BackendInfo | undefined) {
  return backend?.options.find((spec) => spec.key === WINDOWS_BASH_OPTION);
}

export function hasBashConsent(backend: BackendInfo, options: Readonly<Record<string, unknown>>): boolean {
  const bash = windowsBashOption(backend);
  return !bash || options[bash.key] === true;
}

// The previous Mac search menu stored the provider's display name.
export function migrateSearchProvider(value: unknown): unknown {
  return value === 'Brave Search' ? 'Ollama Web Search' : value;
}

function needsSearchProvider(backend: BackendInfo, options: Readonly<Record<string, unknown>>): boolean {
  const spec = backend.options.find((option) => option.key === 'searchProvider');
  if (!spec) return false;
  const selected = options.searchProvider === undefined ? spec.default : migrateSearchProvider(options.searchProvider);
  return selected !== 'Ollama Web Search';
}

/** 道具の利用を切り替える設定（BackendInfo.toolsOption）を、利用者が有効にしているか（切り替えのないバックエンドでは false） */
export function toolsRequested(backend: BackendInfo, options: Readonly<Record<string, unknown>>): boolean {
  return backend.toolsOption !== null && options[backend.toolsOption] === true;
}

/**
 * その設定で道具を使えるか。切り替えのないバックエンドは常に使える。切り替えがあるバックエンドは、有効にしていて、
 * 選んだモデルが道具に対応しているときだけ（Rust の BackendInfo::tools_enabled と同じ）
 */
export function toolsEnabled(backend: BackendInfo, model: string, options: Readonly<Record<string, unknown>>): boolean {
  if (backend.toolsOption === null) return true;
  const spec = backend.models.find((candidate) => candidate.id === (model || backend.defaultModel));
  return toolsRequested(backend, options) && spec?.tools === true;
}

/** エージェントの権限のうち、その AI（バックエンド・モデル・設定）で使える操作。道具を使えない設定なら何も使えない（会話専用） */
export function modelPermissions(
  permissions: Permissions,
  backend: BackendInfo | undefined,
  model: string,
  options: Readonly<Record<string, unknown>>,
  legacy = false,
  explicitPermissions: readonly PermissionKey[] = [],
): Permissions {
  if (
    backend &&
    (!toolsEnabled(backend, model, options) ||
      missingRequiredPermissions(permissions, backend, model, options, explicitPermissions).length > 0)
  ) {
    return Object.fromEntries(PERMISSION_ORDER.map((key) => [key, false])) as Permissions;
  }
  return supportedPermissions(permissions, backend, legacy, options);
}

export function missingRequiredPermissions(
  permissions: Permissions,
  backend: BackendInfo | undefined,
  model: string,
  options: Readonly<Record<string, unknown>>,
  explicitPermissions: readonly PermissionKey[] = [],
): PermissionKey[] {
  if (!backend || !toolsEnabled(backend, model, options)) return [];
  const required = [
    ...(backend.requiredPermissions ?? []),
    ...backend.unrestricted.filter((key) => explicitPermissions.includes(key)),
  ];
  return [...new Set(required)].filter((key) => !permissions[key]);
}

export interface UnusablePermission {
  key: PermissionKey;
  /** 使えない理由（画面に出す文） */
  reason: string;
}

/**
 * 設定では許可されているのに、その AI では使わない操作と理由。権限を広げて使えるようにはしない
 * （守れない操作を外すだけ）ので、利用者に権限の変更は促さない。
 */
export function unusablePermissions(
  permissions: Permissions,
  backend: BackendInfo | undefined,
  model: string,
  options: Readonly<Record<string, unknown>>,
  legacy = false,
): UnusablePermission[] {
  if (!backend) return [];
  const withTools = supportedPermissions(permissions, backend, legacy, options);
  const enabled = toolsEnabled(backend, model, options);
  const toolsLabel = backend.options.find((option) => option.key === backend.toolsOption)?.label ?? t('toolsFallback');
  return PERMISSION_ORDER.filter((key) => permissions[key] && (!withTools[key] || !enabled)).map((key) => {
    if (key === 'webSearch' && enabled && needsSearchProvider(backend, options))
      return { key, reason: t('unusableSearchProvider') };
    if (withTools[key]) {
      return { key, reason: t('unusableNeedsTools', { tools: t('quote', { text: toolsLabel }) }) };
    }
    if (!backend.capabilities[key]) return { key, reason: t('unusableNoTool', { backend: backend.label }) };
    const bash = windowsBashOption(backend);
    if (key === 'runCommands' && bash && !hasBashConsent(backend, options)) return { key, reason: bash.description };
    const rules = legacy
      ? backend.permissionRules
      : [...backend.permissionRules, ...(backend.strictPermissionRules ?? [])];
    const missing = [...new Set(rules.filter((rule) => rule.when === key).flatMap((rule) => rule.requires))].filter(
      (required) => !withTools[required],
    );
    const needs =
      missing.length > 0 ? t('unusableNeedsGrants', { missing: quotedPermissions(missing) }) : t('unusableNever');
    return { key, reason: t('unusableUnsafe', { backend: backend.label, needs }) };
  });
}

/** オフの制限をバックエンドが保証できない項目。 */
export function unrestrictedPermissions(
  permissions: Permissions,
  backend: BackendInfo | undefined,
  usable?: Permissions,
  legacy = false,
): PermissionKey[] {
  if (!backend) return [];
  const exposed = new Set([...backend.unrestricted, ...(backend.requiredPermissions ?? [])]);
  if (legacy && backend.legacyReadWithOutsideWrite && usable?.writeAnywhere && usable.readFiles)
    exposed.add('readAnywhere');
  // Windows の同意と3許可は modelPermissions で確認済み。道具の許可や起動条件は変えない。
  if (windowsBashOption(backend) && usable?.runCommands) {
    exposed.add('writeFiles');
    exposed.add('writeAnywhere');
    exposed.add('webSearch');
    exposed.add('webFetch');
  }
  return PERMISSION_ORDER.filter((key) => exposed.has(key) && !permissions[key]);
}
