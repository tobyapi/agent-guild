// 道具に渡されたパスが指す実体と、それが役割の範囲の中にあるかの判定（Seatbelt の有無に関係なく、先に行う）。
import { lstat, realpath } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { isJsonObject } from '../../line-parser.ts';
import { unsafePathForm } from '../tool-paths.ts';
import { BackendError, isInside, type RunRequest } from '../types.ts';
import { canIsolate } from './sandbox.ts';

/** 外への書き込みは、Seatbelt が使えるときだけ。旧版では外への読み取りも含んでいた。 */
export function anywhere(request: RunRequest, write: boolean): boolean {
  return canIsolate() && request.permissions.writeAnywhere && (write || request.legacyPermissions === true);
}

export async function fileTarget(request: RunRequest, path: string, write: boolean): Promise<string> {
  const absolute = resolve(request.workspace, path);
  // 開くだけで外へ接続するネットワークパスなどは、実体を調べる前に断る
  const roots = [request.workspace, ...request.readableDirs];
  const form = unsafePathForm(absolute, roots);
  if (form !== null) throw new BackendError('unsupported_permission', form);
  let target: string;
  try {
    target = await realpath(absolute);
  } catch (error) {
    if (!write || !isJsonObject(error) || error.code !== 'ENOENT') throw error;
    if (
      await lstat(absolute).then(
        (info) => info.isSymbolicLink(),
        () => false,
      )
    )
      throw new BackendError('unsupported_permission', 'リンク先を確認できません');
    target = resolve(await realpath(dirname(absolute)), basename(absolute));
  }
  if (!anywhere(request, write)) {
    const roots = await Promise.all(
      (write ? [request.workspace] : [request.workspace, ...request.readableDirs]).map((root) => realpath(root)),
    );
    if (!roots.some((root) => isInside(target, root)))
      throw new BackendError('unsupported_permission', '許可されたフォルダの外です');
  }
  return target;
}
