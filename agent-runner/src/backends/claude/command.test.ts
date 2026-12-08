// すべての役割のコマンド: 隔離が使える PC でだけ、認証環境を継がない隔離された道具を渡す。
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cases from '../../../../contracts/behavior/role-permissions.json' with { type: 'json' };
import type { Permissions } from '../../protocol.ts';
import { prepareCommandSandbox } from '../command-sandbox.ts';
import { runRequest } from '../run.test-support.ts';
import { usablePermissions, type RunRequest } from '../types.ts';
import { claudeAdapter } from '../claude.ts';
import { COMMAND_TOOL, commandDescription, handleCommand } from './command.ts';
import { claudeOptions } from './options.ts';
import { POST_TOOL } from './post.ts';
import { commandMode, permissionRules, unenforceableReason } from './rules.ts';
import { registeredToolResult, registeredToolsHook, toolsFor } from './tool-policy.ts';

const role = (name: string): Permissions => cases.find((row) => row.name === `${name} / claude`)!.permissions;
const ROLES = ['発案者', '専門家', 'マネージャー'];
const ALL_ROLES = ['作業者', ...ROLES];
const available = await prepareCommandSandbox();

const infoFor = (sandboxed: boolean) => {
  const info = claudeAdapter.info();
  return {
    ...info,
    capabilities: { ...info.capabilities, runCommands: sandboxed },
    permissionRules: permissionRules(),
  };
};

describe('コマンドの渡し方（隔離の有無を引数で指定）', () => {
  it('すべての役割で隔離があるときだけアプリ側の道具を使い、内蔵 Bash には戻さない', () => {
    for (const name of ALL_ROLES) {
      expect(commandMode(role(name), true), name).toBe('sandbox');
      expect(commandMode(role(name), false), name).toBe('none');
    }
    expect(commandMode({ ...role('専門家'), runCommands: false }, true)).toBe('none');
  });

  it('隔離があるときだけコマンド能力を申告し、なければすべての役割からコマンドだけを外す', () => {
    expect(permissionRules().map((rule) => rule.when)).toEqual(['writeAnywhere']);
    for (const name of ALL_ROLES) {
      const usable = usablePermissions(role(name), infoFor(true), true);
      expect(usable, name).toEqual(role(name));
      expect(unenforceableReason(usable, true)).toBeNull();
      const without = usablePermissions(role(name), infoFor(false), true);
      expect(without, name).toEqual({ ...role(name), runCommands: false });
      expect(unenforceableReason(role(name), false)).toContain('コマンド');
    }
  });

  it('隔離があっても、役割にない操作（外への書き込み・Web）は増えない', () => {
    for (const name of ROLES) {
      const usable = usablePermissions(role(name), infoFor(true));
      expect(usable).toMatchObject({
        writeAnywhere: false,
        webFetch: role(name).webFetch,
        webSearch: role(name).webSearch,
      });
    }
  });

  it('道具の説明は、作業者が信頼モード（dev）のときだけ通信できる先を書き、ほかは「ネットワークは使えません」', () => {
    const dev = { commandNetwork: 'dev' };
    expect(commandDescription({ permissions: role('作業者'), options: dev })).toContain(
      process.platform === 'darwin' ? 'ネットワークは使えません' : '開発用のサイト',
    );
    expect(commandDescription({ permissions: role('作業者'), options: {} })).toContain('ネットワークは使えません');
    for (const name of ROLES)
      expect(commandDescription({ permissions: role(name), options: dev }), name).toContain('ネットワークは使えません');
  });
});

describe.skipIf(!available)('隔離が使える PC での Claude の道具（本物の MXC）', () => {
  let root: string;
  const request = (name: string): RunRequest => ({
    ...runRequest('claude'),
    workspace: join(root, 'work'),
    stateDir: join(root, 'state'),
    readableDirs: [join(root, 'peer')],
    permissions: role(name),
    legacyPermissions: true,
  });
  const run = () => ({
    abortController: new AbortController(),
    pluginDir: null,
    onPost: vi.fn(),
    onUsage: vi.fn(),
    executable: 'unused',
  });
  const text = (result: { content: { text: string }[] }) => result.content[0]!.text;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'claude-command-')));
    for (const dir of ['work', 'peer', 'outside', 'state']) await mkdir(join(root, dir));
    await writeFile(join(root, 'peer', 'artifact.txt'), 'shared artifact');
    await writeFile(join(root, 'outside', 'secret.txt'), 'OUTSIDE-SECRET');
  });
  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it.each(ALL_ROLES)('%s: Bash は渡さず、隔離の中のコマンドの道具を確認なしで使えるようにする', (name) => {
    const req = request(name);
    expect(claudeAdapter.info().permissionRules.map((rule) => rule.when)).toEqual(
      process.platform === 'darwin' ? ['writeAnywhere', 'readAnywhere'] : ['writeAnywhere'],
    );
    expect(usablePermissions(req.permissions, claudeAdapter.info(), req.legacyPermissions)).toEqual(req.permissions);
    expect(toolsFor(req.permissions)).not.toContain('Bash');
    const options = claudeOptions(req, run());
    expect(options.tools).not.toContain('Bash');
    expect(options.allowedTools).toEqual(expect.arrayContaining([POST_TOOL, COMMAND_TOOL]));
    expect(registeredToolResult(COMMAND_TOOL, req.permissions, {})).toMatchObject({ behavior: 'allow' });
    expect(registeredToolResult('Bash', req.permissions, {})).toMatchObject({ behavior: 'deny' });
  });

  it('コマンドの道具は、アプリが作った guild サーバーのものだけを通す', async () => {
    const hook = registeredToolsHook([COMMAND_TOOL]);
    const call = (source?: string) =>
      hook(
        {
          hook_event_name: 'PreToolUse',
          tool_name: COMMAND_TOOL,
          tool_input: {},
          ...(source ? { mcp_server: { source, name: 'guild' } } : {}),
        } as Parameters<typeof hook>[0],
        'tool-1',
        { signal: new AbortController().signal },
      );
    expect(await call('sdk')).toEqual({});
    for (const source of ['claudeai', 'user', 'plugin', undefined]) {
      expect(await call(source)).toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
    }
  });

  it.skipIf(process.platform !== 'win32')(
    '専門家のコマンドは作業フォルダに書け、相談元は読めるだけ、範囲の外と通信は使えない',
    async () => {
      const outside = join(root, 'outside');
      const result = await handleCommand(
        request('専門家'),
        [
          'Set-Content result.txt done; Get-Content result.txt',
          `Get-Content "${join(root, 'peer', 'artifact.txt')}"`,
          `try { Get-Content "${join(outside, 'secret.txt')}" -ErrorAction Stop; 'outside read: allowed' } catch { 'outside read: denied' }`,
          `try { Set-Content "${join(outside, 'x.txt')}" x -ErrorAction Stop; 'outside write: allowed' } catch { 'outside write: denied' }`,
          `try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('example.com', 443); 'network: allowed' } catch { 'network: blocked' }`,
        ].join('\n'),
        new AbortController().signal,
      );
      expect(result.isError).toBeUndefined();
      expect(text(result).split(/\r?\n/).filter(Boolean)).toEqual([
        '終了コード: 0',
        'done',
        'shared artifact',
        'outside read: denied',
        'outside write: denied',
        'network: blocked',
      ]);
      expect((await readFile(join(root, 'work', 'result.txt'), 'utf8')).slice(1).trim()).toBe('done');
      await expect(readFile(join(outside, 'x.txt'))).rejects.toHaveProperty('code', 'ENOENT');
    },
    60_000,
  );

  it('終了コードをそのまま返し、空のコマンドと動かせなかった場合はエラーとして返す', async () => {
    const signal = new AbortController().signal;
    expect(
      text(
        await handleCommand(
          request('発案者'),
          process.platform === 'darwin' ? 'exit 4' : 'cmd.exe /d /c exit 4',
          signal,
        ),
      ),
    ).toContain('終了コード: 4');
    expect(await handleCommand(request('発案者'), '  ', signal)).toMatchObject({ isError: true });
    const tooLong = await handleCommand(request('発案者'), 'x'.repeat(9000), signal);
    expect(tooLong).toMatchObject({ isError: true });
    expect(text(tooLong)).toContain('コマンドを実行できませんでした');
  }, 60_000);
});
