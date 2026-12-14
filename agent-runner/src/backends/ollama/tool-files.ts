import { localFile } from './local-file.ts';
import { fileTarget } from './file-target.ts';
import { realpath } from 'node:fs/promises';
import { relative, resolve, join } from 'node:path';
import { OUTPUT_LIMIT } from './limits.ts';
import { BackendError, isInside, type RunRequest } from '../types.ts';
import type { JsonObject } from '../../line-parser.ts';

function writeContent(content: unknown): string {
  if (typeof content !== 'string' || Buffer.byteLength(content) > OUTPUT_LIMIT)
    throw new BackendError('bad_request', '書き込みは32KiBまでです');
  if (!content.trim())
    throw new BackendError(
      'bad_request',
      '書き込む内容が空です。content に保存する本文を入れて、もう一度 write_file を呼んでください',
    );
  return content;
}

export async function executeFile(
  request: RunRequest,
  name: string,
  args: JsonObject,
  value: string,
  signal: AbortSignal,
): Promise<string> {
  signal.throwIfAborted();
  const workspace = await realpath(request.workspace);
  if (process.platform === 'darwin' || isInside(workspace, resolve(request.stateDir)))
    throw new BackendError('unsupported_permission', 'ファイル操作を許可できません');
  const memory = resolve(request.workspace, value) === join(request.workspace, 'MEMORY.md');
  const target = await fileTarget(request, value, name === 'write_file');
  if (memory && relative(target, join(await realpath(request.workspace), 'MEMORY.md')) !== '')
    throw new BackendError('unsupported_permission', 'MEMORY.mdのリンク先は操作できません');
  if (isInside(target, request.stateDir) && name === 'write_file')
    throw new BackendError('unsupported_permission', '管理領域への書き込みは許可されていません');
  const roots = await Promise.all(
    (name === 'write_file' ? [request.workspace] : [request.workspace, ...request.readableDirs]).map((root) =>
      realpath(root),
    ),
  );
  const mode = name as 'read_file' | 'list_files' | 'write_file';
  const content = mode === 'write_file' ? writeContent(args.content) : undefined;
  signal.throwIfAborted();
  return localFile({ path: target, roots, mode, content, limit: OUTPUT_LIMIT });
}
