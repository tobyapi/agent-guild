import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pretendPlatform, runRequest } from '../run.test-support.ts';
import { runInSandbox } from '../command-sandbox.ts';
import { runRoleCommand } from './role-command.ts';

vi.mock('../command-sandbox.ts', () => ({ commandSandboxReady: () => true, runInSandbox: vi.fn() }));
pretendPlatform('darwin');

let root: string;
beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'guild-scope-')));
  for (const dir of ['work', 'state/guild-skills', 'shared']) await mkdir(join(root, dir), { recursive: true });
  vi.mocked(runInSandbox).mockReset().mockResolvedValue('exit=0\n');
});
afterEach(async () => rm(root, { recursive: true, force: true }));

const run = (workspace: string, extraReadable: string[]) =>
  runRoleCommand(
    {
      ...runRequest('claude'),
      workspace,
      dataRoot: root,
      stateDir: join(root, 'state'),
      readableDirs: [join(root, 'shared')],
    },
    'true',
    { extraReadable, signal: new AbortController().signal, timeoutMs: 1000, outputLimit: 1024 },
  );

it('keeps overlapping management roots out of the command scope before launch', async () => {
  for (const dir of [root, join(root, 'state')])
    await expect(run(dir, [])).rejects.toMatchObject({ code: 'unsupported_permission' });
  expect(runInSandbox).not.toHaveBeenCalled();
});

it('retains the staged skill and normal shared directory and excludes invalid extra grants', async () => {
  const staged = join(root, 'state/guild-skills');
  await run(join(root, 'work'), [staged, join(root, 'state'), root]);
  expect(vi.mocked(runInSandbox).mock.calls[0]?.[0].readable).toEqual([join(root, 'shared'), staged]);
});
