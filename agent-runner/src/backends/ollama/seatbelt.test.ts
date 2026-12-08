import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { ollamaAdapter } from '../ollama.ts';
import { pretendPlatform, REAL_MACOS, runContext, runRequest } from '../run.test-support.ts';
import { executeAction, outputFormat } from './actions.ts';
import * as seatbelt from '../command-sandbox/macos-seatbelt.ts';
import { NESTED_SEATBELT_DENIED } from './seatbelt.test-support.ts';
import { toolNames } from './tools.ts';

pretendPlatform('darwin');

it.skipIf(!REAL_MACOS)('この Mac の隔離起動の対照試験と実際の権限申告が一致する', () => {
  const available = !NESTED_SEATBELT_DENIED;
  expect(ollamaAdapter.info().capabilities).toMatchObject({
    readFiles: available,
    writeFiles: available,
    writeAnywhere: available,
    runCommands: available,
  });
});

it('Seatbelt が使えない macOS ではファイル・コマンドを実行せず、投稿とスキルを使える', async () => {
  const probe = vi.spyOn(seatbelt, 'seatbeltAvailable').mockReturnValue(false);
  const root = await realpath(await mkdtemp(join(tmpdir(), 'guild-seatbelt-')));
  try {
    const request = runRequest('ollama');
    request.workspace = join(root, 'work');
    request.stateDir = join(root, 'state');
    request.options.enableTools = true;
    request.permissions.writeAnywhere = true;
    request.skills = [{ name: 'sample', description: 'fixture', body: 'fixture skill', dir: null, files: [] }];
    await mkdir(request.workspace);
    const marker = join(request.workspace, 'marker');
    await writeFile(marker, 'unchanged');
    const context = runContext();
    expect(ollamaAdapter.info().capabilities).toMatchObject({
      readFiles: false,
      writeFiles: false,
      runCommands: false,
      writeAnywhere: false,
      skills: true,
    });
    expect(toolNames(request)).toEqual(['read_skill', 'post']);
    expect(outputFormat(request).properties.action.enum).toEqual(['final', 'read_skill', 'post']);
    for (const action of [
      { tool: 'run_command', command: 'printf changed > marker' },
      { tool: 'read_file', path: 'marker' },
      { tool: 'write_file', path: 'marker', content: 'changed' },
      { tool: 'write_file', path: 'MEMORY.md', content: 'changed' },
    ]) {
      await expect(executeAction(action, request, context)).rejects.toHaveProperty('code', 'unsupported_permission');
    }
    expect(await readFile(marker, 'utf8')).toBe('unchanged');
    await expect(readFile(join(request.workspace, 'MEMORY.md'))).rejects.toHaveProperty('code', 'ENOENT');
    expect(await executeAction({ tool: 'read_skill', name: 'sample' }, request, context)).toBe('fixture skill');
    await executeAction({ tool: 'post', text: 'ok' }, request, context);
    expect(context.onPost).toHaveBeenCalledWith('ok');
  } finally {
    probe.mockRestore();
    await rm(root, { recursive: true, force: true });
  }
});
