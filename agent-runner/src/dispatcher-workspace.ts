import type { Stats } from 'node:fs';
import { lstat, mkdir, readdir, realpath, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { BackendError, isInside, type ImageRequest, type RunRequest } from './backends/types.ts';

type ManagedWorkspace = Pick<RunRequest, 'backend' | 'dataRoot' | 'workspace' | 'stateDir'>;
type PreparedPaths = { dataRoot: string; workspace: string; stateDir: string };

/** Rust が指定した作業場所と管理領域を、ジョブが受理されてから準備する。 */
export async function prepareRunWorkspace(request: RunRequest, signal: AbortSignal): Promise<void> {
  const { dataRoot, workspace, stateDir } = await managedPaths(request);
  await rejectLinkedComponents(dataRoot, workspace);
  await rejectLinkedComponents(dataRoot, stateDir);
  await requireExistingContainedRealPath(dataRoot, workspace);
  await requireExistingContainedRealPath(dataRoot, stateDir);
  await rejectLinkedTree(dataRoot, stateDir);
  await mkdir(workspace, { recursive: true });
  await requireContainedRealPath(dataRoot, workspace);
  signal.throwIfAborted();
  await rm(stateDir, { recursive: true, force: true });
  signal.throwIfAborted();
  await mkdir(stateDir, { recursive: true });
  await requireContainedRealPath(dataRoot, stateDir);
}

/** Rust が準備した画像生成用の場所も、アダプタに渡す前に同じ境界へ束縛する。 */
export async function validateImageWorkspace(request: ImageRequest, signal: AbortSignal): Promise<void> {
  const { dataRoot, workspace, stateDir } = await managedPaths(request);
  const output = resolve(request.output);
  if (!isAbsolute(request.output) || !isInside(output, workspace)) throw invalidWorkspace();
  await rejectLinkedComponents(dataRoot, workspace);
  await rejectLinkedComponents(dataRoot, stateDir);
  await rejectLinkedComponents(dataRoot, dirname(output));
  await rejectLinkedOutput(dataRoot, output);
  await rejectLinkedTree(dataRoot, stateDir);
  await requireContainedRealPath(dataRoot, workspace);
  await requireContainedRealPath(dataRoot, stateDir);
  signal.throwIfAborted();
}

async function managedPaths(request: ManagedWorkspace): Promise<PreparedPaths> {
  const dataRoot = resolve(request.dataRoot);
  const workspace = resolve(request.workspace);
  const stateDir = resolve(request.stateDir);
  if (!isAbsolute(request.dataRoot) || !isAbsolute(request.workspace) || !isAbsolute(request.stateDir)) {
    throw invalidWorkspace();
  }
  const owner = dirname(workspace);
  const collection = dirname(owner);
  if (
    basename(workspace) !== 'work' ||
    !['agents', 'tools'].includes(basename(collection)) ||
    dirname(collection) !== dataRoot ||
    stateDir !== join(owner, 'state', request.backend)
  ) {
    throw invalidWorkspace();
  }
  let canonicalRoot: string;
  try {
    canonicalRoot = await realpath(dataRoot);
  } catch {
    throw invalidWorkspace();
  }
  if (relative(dataRoot, canonicalRoot) !== '') throw invalidWorkspace();
  return { dataRoot: canonicalRoot, workspace, stateDir };
}

async function rejectLinkedComponents(dataRoot: string, target: string): Promise<void> {
  let current = dataRoot;
  for (const component of relative(dataRoot, target).split(sep).filter(Boolean)) {
    current = join(current, component);
    try {
      const metadata = await lstat(current);
      if (metadata.isSymbolicLink() || !metadata.isDirectory()) throw invalidWorkspace();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
  }
}

async function requireContainedRealPath(dataRoot: string, target: string): Promise<void> {
  let actual: string;
  try {
    actual = await realpath(target);
  } catch {
    throw invalidWorkspace();
  }
  if (!isInside(actual, dataRoot)) throw invalidWorkspace();
}

async function requireExistingContainedRealPath(dataRoot: string, target: string): Promise<void> {
  let actual: string;
  try {
    actual = await realpath(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw invalidWorkspace();
  }
  if (!isInside(actual, dataRoot)) throw invalidWorkspace();
}

async function rejectLinkedTree(dataRoot: string, path: string): Promise<void> {
  let metadata: Stats;
  try {
    metadata = await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  if (metadata.isSymbolicLink() || !metadata.isDirectory()) throw invalidWorkspace();
  await requireContainedRealPath(dataRoot, path);
  for (const child of await readdir(path)) {
    const target = join(path, child);
    const childMetadata = await lstat(target);
    if (childMetadata.isSymbolicLink()) throw invalidWorkspace();
    if (childMetadata.isDirectory()) await rejectLinkedTree(dataRoot, target);
  }
}

async function rejectLinkedOutput(dataRoot: string, output: string): Promise<void> {
  try {
    const metadata = await lstat(output);
    if (metadata.isSymbolicLink() || metadata.isDirectory()) throw invalidWorkspace();
    await requireContainedRealPath(dataRoot, output);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
}

function invalidWorkspace(): BackendError {
  return new BackendError('bad_request', '作業場所と管理領域の組み合わせが不正です');
}
