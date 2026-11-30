import { mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runRequest } from './backends/run.test-support.ts';
import { prepareRunWorkspace, validateImageWorkspace } from './dispatcher-workspace.ts';

let root: string;

beforeEach(async () => {
  const { mkdtemp } = await import('node:fs/promises');
  root = await realpath(await mkdtemp(join(tmpdir(), 'guild-workspace-boundary-')));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const request = () => ({
  ...runRequest('codex'),
  dataRoot: root,
  workspace: join(root, 'agents', 'a1', 'work'),
  stateDir: join(root, 'agents', 'a1', 'state', 'codex'),
  prepareWorkspace: true as const,
});

describe('managed workspace boundary', () => {
  it('creates ordinary managed paths and refreshes state', async () => {
    const value = request();
    await mkdir(value.stateDir, { recursive: true });
    await writeFile(join(value.stateDir, 'stale'), 'old');

    await prepareRunWorkspace(value, new AbortController().signal);

    await expect(readFile(join(value.stateDir, 'stale'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(realpath(value.workspace)).resolves.toBe(value.workspace);
    await expect(realpath(value.stateDir)).resolves.toBe(value.stateDir);
  });

  it('rejects a work junction before touching managed state', async () => {
    const value = request();
    const outside = join(root, 'outside-work');
    await mkdir(outside);
    await mkdir(value.stateDir, { recursive: true });
    await writeFile(join(value.stateDir, 'keep'), 'managed');
    await symlink(outside, value.workspace, 'junction');

    await expect(prepareRunWorkspace(value, new AbortController().signal)).rejects.toMatchObject({
      code: 'bad_request',
    });
    await expect(readFile(join(value.stateDir, 'keep'), 'utf8')).resolves.toBe('managed');
  });

  it('rejects a state junction without deleting its external target', async () => {
    const value = request();
    const outside = join(root, 'outside-state');
    await mkdir(value.workspace, { recursive: true });
    await mkdir(outside);
    await writeFile(join(outside, 'keep'), 'external');
    await mkdir(join(root, 'agents', 'a1', 'state'), { recursive: true });
    await symlink(outside, value.stateDir, 'junction');

    await expect(prepareRunWorkspace(value, new AbortController().signal)).rejects.toMatchObject({
      code: 'bad_request',
    });
    await expect(readFile(join(outside, 'keep'), 'utf8')).resolves.toBe('external');
  });

  it('accepts a prepared image workspace only with output inside work', async () => {
    const workspace = join(root, 'tools', 'frames', 'work');
    const stateDir = join(root, 'tools', 'frames', 'state', 'codex');
    await mkdir(workspace, { recursive: true });
    await mkdir(stateDir, { recursive: true });
    const image = {
      type: 'image' as const,
      id: 'frame-1',
      backend: 'codex',
      dataRoot: root,
      workspace,
      stateDir,
      systemPrompt: '',
      prompt: 'draw',
      skills: [],
      output: join(workspace, 'frame.png'),
    };

    await expect(validateImageWorkspace(image, new AbortController().signal)).resolves.toBeUndefined();
    await expect(
      validateImageWorkspace({ ...image, output: join(root, 'outside.png') }, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'bad_request' });
    const outside = join(root, 'external-frame.png');
    await writeFile(outside, 'external');
    await symlink(outside, image.output);
    await expect(validateImageWorkspace(image, new AbortController().signal)).rejects.toMatchObject({
      code: 'bad_request',
    });
  });
});
