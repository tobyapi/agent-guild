import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';
import * as seatbeltProcess from '../command-sandbox/macos-process.ts';
import { pretendMacOS, runRequest } from '../run.test-support.ts';
import { readLocal } from './read.ts';
import { writeMacFile } from './write.ts';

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

it('uses the physical workspace for relative and absolute paths through its registered alias', async ({
  onTestFinished,
}) => {
  const helper = vi.spyOn(seatbeltProcess, 'runSeatbeltProcess').mockResolvedValue('exit=0\nwritten');
  onTestFinished(() => {
    helper.mockRestore();
  });
  for (const path of ['note', join(request.workspace, 'note')]) {
    expect(await readLocal(request, path, signal)).toBe('workspace');
    expect(await writeMacFile(request, path, 'new', signal)).toBe('written');
  }
  expect(helper).toHaveBeenCalledTimes(2);
  for (const call of helper.mock.calls) {
    expect(JSON.parse(call[6]!)).toMatchObject({ path: join(physical, 'note'), roots: [join(physical, 'note')] });
  }
});

it('rejects links and parent paths outside an aliased workspace before writing', async ({ onTestFinished }) => {
  await symlink(root, join(physical, 'escape'), 'junction');
  await symlink(physical, join(physical, 'internal'), 'junction');
  const helper = vi.spyOn(seatbeltProcess, 'runSeatbeltProcess').mockResolvedValue('exit=0\nwritten');
  onTestFinished(() => {
    helper.mockRestore();
  });
  for (const path of [
    'internal/note',
    'escape/note',
    join(request.workspace, 'escape', 'note'),
    '../note',
    join(root, 'note'),
  ]) {
    await expect(readLocal(request, path, signal)).rejects.toHaveProperty('code', 'unsupported_permission');
    await expect(writeMacFile(request, path, 'changed', signal)).rejects.toHaveProperty(
      'code',
      'unsupported_permission',
    );
  }
  expect(helper).not.toHaveBeenCalled();
  expect(await readFile(join(root, 'note'), 'utf8')).toBe('outside');
});
