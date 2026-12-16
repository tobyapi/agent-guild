import { pretendPlatform } from '../run.test-support.ts';
import { mkdtempSync, mkdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { Permissions } from '../../protocol.ts';
import type { RunRequest } from '../types.ts';
import { fileAccessPolicy } from './permissions.ts';
import { permissionRules, unenforceableReason } from './rules.ts';
import { offersBash } from './sandbox.ts';

const ROOT = realpathSync(mkdtempSync(join(tmpdir(), 'guild-policy-')));
const WORK = join(ROOT, 'a1', 'work');
const PEER = join(ROOT, 'a0', 'work');
mkdirSync(WORK, { recursive: true });
mkdirSync(PEER, { recursive: true });
afterAll(() => rmSync(ROOT, { recursive: true, force: true }));
const WORKER: Permissions = {
  webSearch: true,
  webFetch: true,
  readFiles: true,
  readAnywhere: false,
  writeFiles: true,
  writeAnywhere: false,
  runCommands: false,
  skills: true,
};
const EXPERT: Permissions = { ...WORKER, writeFiles: false };

const request = (permissions: Permissions): RunRequest => ({
  type: 'run',
  id: 'j1',
  backend: 'claude',
  dataRoot: ROOT,
  workspace: WORK,
  stateDir: join(ROOT, 'a1', 'state', 'claude'),
  readableDirs: [PEER],
  systemPrompt: '',
  prompt: '',
  intent: '',
  model: '',
  permissions,
  skills: [],
  images: [],
  options: {},
});

async function decide(permissions: Permissions, toolName: string, input: Record<string, unknown>): Promise<string> {
  const context = { signal: new AbortController().signal, toolUseID: 'tool-1', requestId: 'request-1' };
  const result = await fileAccessPolicy(request(permissions))(toolName, input, context);
  return result?.behavior ?? 'none';
}

describe('fileAccessPolicy', () => {
  pretendPlatform('linux');
  it('書き込みは作業場所の中だけ（相対パスは作業場所から）', async () => {
    expect(await decide(WORKER, 'Write', { file_path: join(WORK, 'report.md') })).toBe('allow');
    expect(await decide(WORKER, 'Edit', { file_path: 'notes/todo.md' })).toBe('allow');
    expect(await decide(WORKER, 'Write', { file_path: join(PEER, 'x.md') })).toBe('deny');
    expect(await decide(WORKER, 'Edit', { file_path: join(ROOT, 'a1', 'state', 'claude', 'x') })).toBe('deny');
    expect(await decide(WORKER, 'Write', { file_path: '../../a0/work/x.md' })).toBe('deny');
  });

  it('書き込み権限がなければ作業場所の中でも拒否する', async () => {
    expect(await decide(EXPERT, 'Write', { file_path: join(WORK, 'report.md') })).toBe('deny');
  });

  it('作業場所の MEMORY.md だけは、読み書きの権限がなくても読み書きできる', async () => {
    const none = { ...EXPERT, readFiles: false };
    expect(await decide(none, 'Edit', { file_path: join(WORK, 'MEMORY.md') })).toBe('allow');
    expect(await decide(none, 'Write', { file_path: 'MEMORY.md' })).toBe('allow');
    expect(await decide(none, 'Read', { file_path: join(WORK, 'MEMORY.md') })).toBe('allow');
    expect(await decide(none, 'Write', { file_path: join(WORK, 'MEMORY.md', 'x.md') })).toBe('deny');
    expect(await decide(none, 'Write', { file_path: join(PEER, 'MEMORY.md') })).toBe('deny');
    expect(await decide(none, 'Read', { file_path: join(WORK, 'notes.md') })).toBe('deny');
  });

  it('読み取りは作業場所と readableDirs だけ', async () => {
    expect(await decide(EXPERT, 'Read', { file_path: join(PEER, 'draft.md') })).toBe('allow');
    expect(await decide(EXPERT, 'Grep', { pattern: 'TODO' })).toBe('allow');
    expect(await decide(EXPERT, 'Glob', { pattern: '*', path: join(ROOT, 'a2', 'work') })).toBe('deny');
    expect(await decide({ ...EXPERT, readFiles: false }, 'Read', { file_path: join(WORK, 'a.md') })).toBe('deny');
  });

  it('道具がホームに読み替える「~」や前後の空白つきのパスは、作業場所の中に見えても拒否する', async () => {
    expect(await decide(EXPERT, 'Grep', { pattern: 'PRIVATE KEY', path: '~/.ssh' })).toBe('deny');
    expect(await decide(EXPERT, 'Glob', { pattern: '*', path: '~' })).toBe('deny');
    expect(await decide(EXPERT, 'LS', { path: ' /etc' })).toBe('deny');
    expect(await decide(EXPERT, 'Read', { file_path: '~/.aws/credentials' })).toBe('deny');
    expect(await decide({ ...EXPERT, readAnywhere: true }, 'Grep', { pattern: 'KEY', path: '~/.ssh' })).toBe('deny');
    expect(await decide({ ...WORKER, writeAnywhere: true }, 'Grep', { pattern: 'x', path: '~/projects' })).toBe(
      'allow',
    );
  });

  it('writeAnywhere なら、作業場所の外でも読み書きできる（読み取りの権限がなければ読めない）', async () => {
    const anywhere = { ...WORKER, writeAnywhere: true };
    const elsewhere = resolve('/projects/app/README.md');
    expect(await decide(anywhere, 'Write', { file_path: elsewhere })).toBe('allow');
    expect(await decide(anywhere, 'Edit', { file_path: join(PEER, 'x.md') })).toBe('allow');
    expect(await decide(anywhere, 'Read', { file_path: elsewhere })).toBe('allow');
    expect(await decide(anywhere, 'Grep', { pattern: 'TODO', path: resolve('/projects') })).toBe('allow');
    expect(await decide({ ...anywhere, readFiles: false }, 'Read', { file_path: elsewhere })).toBe('deny');
    expect(await decide(anywhere, 'Bash', { command: 'ls' })).toBe('deny');
  });

  it('コマンドを許していなければ Bash は canUseTool では許さない', async () => {
    expect(await decide(WORKER, 'Bash', { command: 'rm -rf /' })).toBe('deny');
  });

  it('コマンドを許した役割の Bash は通す（囲いは Claude Code の sandbox）。囲いの外で動かす指定は拒否する', async () => {
    const commands = { ...WORKER, runCommands: true };
    expect(await decide(commands, 'Bash', { command: 'npm test' })).toBe('allow');
    expect(await decide(commands, 'Bash', { command: 'ls', dangerouslyDisableSandbox: true })).toBe('deny');
    expect(await decide({ ...commands, readFiles: false }, 'Bash', { command: 'ls' })).toBe('deny');
  });
});

describe('unenforceableReason', () => {
  it('作業場所の外への書き込みは、書き込みを許すときだけ', () => {
    expect(unenforceableReason({ ...WORKER, writeAnywhere: true })).toBeNull();
    expect(unenforceableReason({ ...EXPERT, writeAnywhere: true })).toContain('書き込み');
  });

  it('コマンドは、読み取りと作業場所の外の読み取りを両方許すときだけ', () => {
    const commands = { ...WORKER, runCommands: true };
    expect(unenforceableReason({ ...commands, readAnywhere: true })).toBeNull();
    expect(unenforceableReason(commands)).toContain('コマンド');
    expect(unenforceableReason({ ...commands, readFiles: false })).toContain('コマンド');
    expect(unenforceableReason({ ...commands, readFiles: false, readAnywhere: true })).toContain('コマンド');
    // コマンドを許していなければ、外の読み取りがなくてもよい
    expect(unenforceableReason(WORKER)).toBeNull();
  });
});

const EVERY_GRANT: Permissions[] = Array.from({ length: 256 }, (_, mask) => {
  const keys = Object.keys(WORKER) as (keyof Permissions)[];
  return Object.fromEntries(keys.map((key, bit) => [key, Boolean(mask & (1 << bit))])) as unknown as Permissions;
});

describe('permissionRules', () => {
  it('コマンドには読み取りと作業場所の外の読み取りが要る、と申告する', () => {
    expect(permissionRules()).toContainEqual({ when: 'runCommands', requires: ['readFiles', 'readAnywhere'] });
    expect(permissionRules()).toContainEqual({ when: 'writeAnywhere', requires: ['writeFiles'] });
  });

  it.each(['darwin', 'linux'] as const)(
    '%s: 規則を満たすなら、コマンドを許した役割にだけ Bash を渡す（規則と offersBash がずれない）',
    (platform) => {
      for (const permissions of EVERY_GRANT) {
        if (unenforceableReason(permissions) !== null) continue;
        expect(offersBash(permissions, platform)).toBe(permissions.runCommands);
        if (offersBash(permissions, platform))
          expect([permissions.readFiles, permissions.readAnywhere]).toEqual([true, true]);
      }
    },
  );
});
