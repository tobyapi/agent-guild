import { lstat, realpath } from 'node:fs/promises';
import { dirname } from 'node:path';
import { macosProfile } from '../command-sandbox/macos-profile.ts';
import { seatbeltAvailable } from '../command-sandbox/macos-seatbelt.ts';
import { runSeatbeltProcess } from '../command-sandbox/macos-process.ts';
import { SCOPED_FILE_SCRIPT } from '../command-sandbox/macos-file-script.ts';
import { BackendError, isInside, type RunRequest } from '../types.ts';
import { approved, excluded, noLinks, safeForm, workspaceTarget } from './read.ts';

export function macToolSandboxReady(): boolean {
  return process.platform === 'darwin' && seatbeltAvailable();
}

/** Only fixed application code receives the selected file. Shell commands never inherit these grants. */
export async function writeMacFile(
  request: RunRequest,
  raw: string,
  content: string,
  signal: AbortSignal,
): Promise<string> {
  signal.throwIfAborted();
  const denied = () => new BackendError('unsupported_permission', 'File write denied by policy.');
  if (!request.permissions.writeFiles || !macToolSandboxReady()) throw denied();
  if (Buffer.byteLength(content) > 32768) throw new BackendError('bad_request', 'File size limit exceeded.');
  safeForm(raw);
  const { workspace, path, original } = await workspaceTarget(request.workspace, raw);
  if (!request.permissions.writeAnywhere && !isInside(path, workspace)) throw denied();
  if (await excluded(path, request, original)) throw denied();
  await noLinks(dirname(path));
  const before = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (before && (!before.isFile() || before.nlink !== 1)) throw denied();
  const node = await realpath(process.execPath);
  const profile = macosProfile({ readable: [node], writable: [path], metadataEverywhere: true });
  const result = await runSeatbeltProcess(
    profile,
    // The fixed helper only uses absolute paths. Node can start without access to the workspace directory.
    '/',
    node,
    ['--no-addons', '--no-warnings', '--input-type=module', '-e', SCOPED_FILE_SCRIPT],
    '/var/empty',
    { signal, timeoutMs: 30000, outputLimit: 32768, node: true },
    JSON.stringify({ path, roots: [path], mode: 'write_file', content, limit: 32768 }),
  );
  if (result !== 'exit=0\nwritten') throw denied();
  return 'written';
}

/** Broad read grants add individual regular files; they do not broaden a shell's profile. */
export async function readMacFile(request: RunRequest, raw: string, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  if (!macToolSandboxReady()) throw new BackendError('unsupported_permission', 'File sandbox unavailable.');
  const { path } = await approved(request, raw);
  const node = await realpath(process.execPath);
  const profile = macosProfile({ readable: [node, path], writable: [], metadataEverywhere: true });
  const result = await runSeatbeltProcess(
    profile,
    '/',
    node,
    ['--no-addons', '--no-warnings', '--input-type=module', '-e', SCOPED_FILE_SCRIPT],
    '/var/empty',
    { signal, timeoutMs: 30000, outputLimit: 32768, node: true },
    JSON.stringify({ path, roots: [path], mode: 'read_file', limit: 32768 }),
  );
  if (!result.startsWith('exit=0\n')) throw new BackendError('unsupported_permission', 'File read denied.');
  return result.slice('exit=0\n'.length);
}
