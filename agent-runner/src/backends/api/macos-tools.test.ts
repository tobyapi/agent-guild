import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as seatbelt from '../command-sandbox/macos-seatbelt.ts';
import { fileAccessPolicy } from '../claude/permissions.ts';
import { claudeOptions, toolsFor } from '../claude/options.ts';
import { outputFormat, executeAction } from '../ollama/actions.ts';
import { toolDefinitions } from '../ollama/tools.ts';
import { RUN_SEATBELT_TESTS } from '../ollama/seatbelt.test-support.ts';
import { pretendMacOS, runRequest, runContext } from '../run.test-support.ts';
import { execute, tools } from './tools.ts';
import { readMacFile, writeMacFile } from './write.ts';
import { supportsVerbatim } from '../claude/mac-cli.ts';
import { readLocal } from './read.ts';
import type { Permissions } from '../../protocol.ts';

const none: Permissions = {
  readFiles: false,
  readAnywhere: false,
  writeFiles: false,
  writeAnywhere: false,
  webSearch: false,
  webFetch: false,
  runCommands: false,
  skills: false,
};
const signal = new AbortController().signal;
let root: string;
async function fixture(backend: string) {
  root = await realpath(await mkdtemp(join(tmpdir(), 'mac-permission-')));
  const request = {
    ...runRequest(backend),
    permissions: { ...none },
    workspace: join(root, 'work'),
    readableDirs: [join(root, 'shared')],
    stateDir: join(root, 'state'),
    options: { enableTools: true },
  };
  for (const dir of [request.workspace, request.stateDir, ...request.readableDirs]) await mkdir(dir);
  await writeFile(join(request.workspace, 'note'), 'workspace');
  await writeFile(join(request.readableDirs[0]!, 'note'), 'shared');
  await writeFile(join(root, 'note'), 'outside');
  return request;
}
afterEach(async () => {
  if (root) await rm(root, { recursive: true, force: true });
});

describe('macOS application tool grants', () => {
  pretendMacOS();
  it('does not make an exception for MEMORY.md or reveal existing text to a write-only model', async () => {
    const request = await fixture('claude');
    const path = join(request.workspace, 'MEMORY.md');
    const options = { signal, toolUseID: 'fixture', requestId: 'fixture' };
    expect(toolsFor(request.permissions)).toEqual([]);
    for (const name of ['Read', 'Write', 'Edit'])
      expect(await fileAccessPolicy(request)(name, { file_path: path }, options)).toHaveProperty('behavior', 'deny');
    expect(tools(request).map(({ name }) => name)).toEqual(['post']);
    await expect(
      execute(request, runContext(), { name: 'write_file', id: '1', args: JSON.stringify({ path, content: 'new' }) }),
    ).rejects.toHaveProperty('code', 'unsupported_permission');
    request.permissions.writeFiles = true;
    expect(await fileAccessPolicy(request)('Write', { file_path: path }, options)).toHaveProperty('behavior', 'deny');
    expect(toolsFor(request.permissions)).toEqual([]);
    expect(tools(request).map(({ name }) => name)).toEqual(['write_file', 'post']);
    vi.spyOn(seatbelt, 'seatbeltAvailable').mockReturnValue(false);
    expect(tools(request).map(({ name }) => name)).toEqual(['post']);
    await expect(writeMacFile(request, path, 'new', signal)).rejects.toHaveProperty('code', 'unsupported_permission');
  });
  it('protects active and future agent and scratch state even when explicitly listed in shared roots', async () => {
    const req = await fixture('claude');
    req.dataRoot = root;
    req.permissions = { ...none, readFiles: true, readAnywhere: true, writeFiles: true, writeAnywhere: true };
    const check = fileAccessPolicy(req);
    const opts = { signal, toolUseID: 'test', requestId: 'test' };
    for (const collection of ['agents', 'tools']) {
      const owner = join(root, collection, 'peer');
      const dir = join(owner, 'state', 'codex');
      req.readableDirs.push(dir);
      await mkdir(dir, { recursive: true });
      const path = join(dir, 'auth.json');
      await writeFile(path, 'fixture');
      await expect(readLocal(req, path, signal)).rejects.toHaveProperty('code', 'unsupported_permission');
      await expect(writeMacFile(req, path, 'replacement', signal)).rejects.toHaveProperty(
        'code',
        'unsupported_permission',
      );
      for (const tool of ['Read', 'Edit', 'Write'])
        expect(await check(tool, { file_path: path }, opts)).toHaveProperty('behavior', 'deny');
      expect(await check('Grep', { path: owner, pattern: 'fixture' }, opts)).toHaveProperty('behavior', 'deny');
      const artifactDir = join(owner, 'work', 'state');
      await mkdir(artifactDir, { recursive: true });
      await writeFile(join(artifactDir, 'note'), 'artifact');
      expect(await readLocal(req, join(artifactDir, 'note'), signal)).toBe('artifact');
    }
  });
  it('keeps app-composed text literal and offers only app-registered skills', async () => {
    const req = await fixture('claude');
    const run = {
      abortController: new AbortController(),
      pluginDir: null,
      onPost: vi.fn(),
      onUsage: vi.fn(),
      executable: 'unused',
    };
    expect(claudeOptions(req, run)).toMatchObject({
      skills: [],
      plugins: [],
      verbatimPrompts: true,
      settings: { autoMemoryEnabled: false, disableSkillShellExecution: true },
      allowedTools: ['mcp__guild__post'],
    });
    req.permissions.skills = true;
    expect(claudeOptions(req, run)).toMatchObject({
      skills: [],
      plugins: [],
      tools: [],
      allowedTools: ['mcp__guild__post', 'mcp__guild__read_skill'],
    });
    expect(supportsVerbatim('2.1.247 (Claude Code)')).toBe(false);
    expect(supportsVerbatim('2.1.248 (Claude Code)')).toBe(true);
    expect(supportsVerbatim('unknown')).toBe(false);
    const skillReq = {
      ...req,
      backend: 'ollama',
      skills: [
        {
          name: 'guide',
          description: 'test',
          body: 'body',
          dir: null,
          files: [{ path: 'asset.txt', content: 'sample' }],
        },
      ],
    };
    await expect(
      executeAction({ tool: 'read_skill', name: 'guide', path: 'asset.txt' }, skillReq, runContext()),
    ).resolves.toContain('sample');
  });
  it('guards URL access at registration and execution in both Ollama tool formats', async () => {
    const req = await fixture('ollama');
    expect(outputFormat(req).properties.action.enum).toEqual(['final', 'post']);
    const action = { tool: 'fetch_url', url: 'http://127.0.0.1/' };
    await expect(executeAction(action, req, runContext())).rejects.toHaveProperty('code', 'unsupported_permission');
    req.permissions.webFetch = true;
    expect(outputFormat(req).properties.action.enum).toContain('fetch_url');
    expect(toolDefinitions(req).map((tool) => tool.function)).toContainEqual(
      expect.objectContaining({ name: 'fetch_url' }),
    );
    await expect(executeAction(action, req, runContext())).rejects.toThrow('public HTTP(S)');
  });
});

describe.runIf(RUN_SEATBELT_TESTS)('real macOS tool isolation', () => {
  it('executes a standalone command without granting reads of workspace or shared data', async () => {
    const req = await fixture('grok');
    req.permissions.runCommands = true;
    const call = (command: string) =>
      execute(req, runContext(), { id: 'fixture', name: 'run_command', args: JSON.stringify({ command }) });
    expect(await call('printf ok')).toBe('exit=0\nok');
    for (const dir of [req.workspace, ...req.readableDirs, root]) {
      expect(await call('exec /bin/cat ' + JSON.stringify(join(dir, 'note')))).not.toMatch(/^exit=0/);
    }
    req.permissions.writeFiles = true;
    expect(await call('printf new > generated')).toBe('exit=0\n');
    expect(await call('exec /bin/cat generated')).not.toMatch(/^exit=0/);
  });
  it('creates and updates a text file under the selected write grant, returning no prior contents', async () => {
    const req = await fixture('deepseek');
    req.permissions.writeFiles = true;
    for (const body of ['first', 'second']) expect(await writeMacFile(req, 'created', body, signal)).toBe('written');
    expect(await readFile(join(req.workspace, 'created'), 'utf8')).toBe('second');
    await expect(writeMacFile(req, '../note', 'changed', signal)).rejects.toHaveProperty(
      'code',
      'unsupported_permission',
    );
    req.permissions.writeAnywhere = true;
    expect(await writeMacFile(req, '../note', 'public', signal)).toBe('written');
    await expect(readMacFile(req, '../note', signal)).rejects.toHaveProperty('code', 'unsupported_permission');
    req.permissions.readFiles = true;
    req.permissions.readAnywhere = true;
    expect(await readMacFile(req, '../note', signal)).toBe('public');
    await expect(writeMacFile(req, '../state/config', 'private', signal)).rejects.toHaveProperty(
      'code',
      'unsupported_permission',
    );
    await expect(writeMacFile(req, '.env', 'private', signal)).rejects.toHaveProperty('code', 'unsupported_permission');
  });
});
