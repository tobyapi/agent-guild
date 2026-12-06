import type { RunRequest } from './backends/types.ts';
import { isJsonObject, type JsonObject } from './line-parser.ts';
import type { PermissionKey, Permissions } from './protocol.ts';

const KEYS = [
  'webSearch',
  'webFetch',
  'readFiles',
  'readAnywhere',
  'writeFiles',
  'writeAnywhere',
  'runCommands',
  'skills',
] as const satisfies readonly PermissionKey[];

export function decodeRunPermissions(
  value: JsonObject,
): Pick<RunRequest, 'permissions' | 'explicitPermissions'> | null {
  const grants = value.permissions;
  if (!isJsonObject(grants) || KEYS.some((key) => typeof grants[key] !== 'boolean')) return null;
  const permissions = Object.fromEntries(KEYS.map((key) => [key, grants[key]])) as Permissions;
  const explicit = value.explicitPermissions;
  if (explicit === undefined) return { permissions };
  if (!Array.isArray(explicit)) return null;
  const explicitPermissions = KEYS.filter((key) => explicit.includes(key));
  return explicitPermissions.length === explicit.length ? { permissions, explicitPermissions } : null;
}
