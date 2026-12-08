import { readMacFile, writeMacFile } from '../api/write.ts';
import { fileTarget } from './file-target.ts';
import { localFile, type LocalFileOperation } from './local-file.ts';
import { SCOPED_FILE_SCRIPT } from '../command-sandbox/macos-file-script.ts';
import { realpath } from 'node:fs/promises';
import { relative, resolve, join } from 'node:path';
import { sandboxProcess } from './subprocess.ts';
import type { Prepared } from './sandbox.ts';
import { OUTPUT_LIMIT } from './limits.ts';
import { BackendError, isInside, type RunRequest } from '../types.ts';
import type { JsonObject } from '../../line-parser.ts';
import { managedMacPath } from '../secret-roots/macos-managed.ts';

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
  prepared: Prepared,
): Promise<string> {
  if (process.platform === 'darwin') {
    const content = name === 'write_file' ? writeContent(args.content) : undefined;
    if (!prepared.isolated)
      throw new BackendError('unsupported_permission', 'この Mac ではファイル操作を隔離できません');
    if (content !== undefined) return writeMacFile(request, value, content, signal);
    if (name === 'read_file') return readMacFile(request, value, signal);
  }
  return workspaceFile(request, name, args, value, signal, prepared);
}

async function workspaceFile(
  request: RunRequest,
  name: string,
  args: JsonObject,
  value: string,
  signal: AbortSignal,
  prepared: Prepared,
): Promise<string> {
  let profile = prepared.profile;
  const run = (exe: string, argv: string[], input?: string) =>
    sandboxProcess(profile, prepared.workspace, exe, argv, signal, input);
  const memory = resolve(request.workspace, value) === join(request.workspace, 'MEMORY.md');
  const target = await fileTarget(request, value, name === 'write_file');
  if (process.platform === 'darwin' && managedMacPath(request, target, name === 'list_files'))
    throw new BackendError('unsupported_permission', '管理領域は操作できません');
  if (memory && relative(target, join(await realpath(request.workspace), 'MEMORY.md')) !== '')
    throw new BackendError('unsupported_permission', 'MEMORY.mdのリンク先は操作できません');
  if (isInside(target, request.stateDir) && name === 'write_file')
    throw new BackendError('unsupported_permission', '管理領域への書き込みは許可されていません');
  // MEMORY is a file-tool exception only; commands keep the original role sandbox.
  if (memory && process.platform !== 'darwin')
    profile += `\n(allow file-read* file-write* (literal ${JSON.stringify(target)}))`;
  // Seatbelt がなければ、ランナーの中でパスと開いた実体を確かめて読み書きする
  return scopedFile(request, name, target, args, prepared.isolated ? run : null, localFile);
}

async function scopedFile(
  request: RunRequest,
  name: string,
  target: string,
  args: Record<string, unknown>,
  run: ((exe: string, argv: string[], input?: string) => Promise<string>) | null,
  direct: (operation: LocalFileOperation) => Promise<string>,
): Promise<string> {
  const roots = await Promise.all(
    (name === 'write_file' ? [request.workspace] : [request.workspace, ...request.readableDirs]).map((root) =>
      realpath(root),
    ),
  );
  const mode = name as 'read_file' | 'list_files' | 'write_file';
  const content = mode === 'write_file' ? writeContent(args.content) : undefined;
  if (run === null) return direct({ path: target, roots, mode, content, limit: OUTPUT_LIMIT });
  const result = await run(
    process.execPath,
    ['--no-addons', '--no-warnings', '--input-type=module', '-e', SCOPED_FILE_SCRIPT],
    JSON.stringify({
      path: target,
      roots,
      mode,
      limit: OUTPUT_LIMIT,
      ...(content === undefined ? {} : { content }),
    }),
  );
  if (!result.startsWith('exit=0\n')) throw new BackendError('unsupported_permission', result);
  return result.slice('exit=0\n'.length);
}
