import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import { pretendMacOS, runRequest } from '../run.test-support.ts';
import { readLocal } from './read.ts';

pretendMacOS();
const signal = new AbortController().signal;
let root: string;
let physical: string;
let request: ReturnType<typeof runRequest>;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'api-workspace-')));
  physical = join(root, 'work');
  const alias = join(root, 'alias');
  await mkdir(physical);
  await symlink(root, alias, 'junction');
  await writeFile(join(physical, 'note'), 'workspace');
  await writeFile(join(root, 'note'), 'outside');
  request = { ...runRequest('deepseek'), workspace: join(alias, 'work'), stateDir: join(root, 'state') };
  return () => rm(root, { recursive: true, force: true });
});

it('uses the physical workspace for relative and absolute paths through its registered alias', async () => {
  for (const path of ['note', join(request.workspace, 'note')]) {
    expect(await readLocal(request, path, signal)).toBe('workspace');
  }
});

it('rejects links and parent paths outside an aliased workspace', async () => {
  await symlink(root, join(physical, 'escape'), 'junction');
  await symlink(physical, join(physical, 'internal'), 'junction');
  for (const path of [
    'internal/note',
    'escape/note',
    join(request.workspace, 'escape', 'note'),
    '../note',
    join(root, 'note'),
  ]) {
    await expect(readLocal(request, path, signal)).rejects.toHaveProperty('code', 'unsupported_permission');
  }
  expect(await readFile(join(root, 'note'), 'utf8')).toBe('outside');
});
