import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { CanUseTool, HookCallback, PreToolUseHookInput } from '@anthropic-ai/claude-agent-sdk';
import cases from '../../../../contracts/behavior/role-permissions.json' with { type: 'json' };
import type { Permissions } from '../../protocol.ts';
import type { RunRequest } from '../types.ts';
import { pretendPlatform } from '../run.test-support.ts';
import { checkedPolicy } from './check.ts';
import { fileAccessPolicy } from './permissions.ts';
import { claudeOptions } from './options.ts';
import { POST_TOOL } from './post.ts';
import { offersBash } from './sandbox.ts';
import { isolatedToolOptions, registeredToolsHook, toolsFor } from './tool-policy.ts';

const workspace = realpathSync(mkdtempSync(join(tmpdir(), 'connector-work-')));
afterAll(() => rmSync(workspace, { recursive: true, force: true }));
const EXTERNAL = [
  'mcp__claude_ai_Gmail__send_message',
  'mcp__claude_ai_Slack__send_message',
  'mcp__claude_ai_Google_Drive__search',
  'mcp__guild__send_message',
  'mcp__guild__run_command',
  'mcp__guild__write_file',
  'Bash',
  'mcp__guild__post_extra',
  'mcp__other__post',
  'ToolSearch',
  'constructor',
];
const context = { signal: new AbortController().signal, toolUseID: 'synthetic', requestId: 'synthetic' };
const request = (permissions: Permissions, options: Record<string, unknown> = {}): RunRequest => ({
  type: 'run',
  id: 'synthetic',
  backend: 'claude',
  dataRoot: '/',
  workspace,
  stateDir: '/synthetic/state',
  readableDirs: [],
  systemPrompt: '',
  prompt: '',
  intent: '',
  model: '',
  permissions,
  skills: [],
  images: [],
  options,
});
const call = (policy: CanUseTool, tool: string, input: Record<string, unknown> = {}) => policy(tool, input, context);
const hookCall = (hook: HookCallback, tool: string, source?: string, input: Record<string, unknown> = {}) =>
  hook(
    {
      hook_event_name: 'PreToolUse',
      tool_name: tool,
      tool_input: input,
      tool_use_id: 'synthetic',
      ...(source ? { mcp_server: { source, name: 'guild' } } : {}),
    } as PreToolUseHookInput,
    'synthetic',
    { signal: context.signal },
  );

describe('Windows の Bash は dispatcher を通さない場合も同意を必須にする', () => {
  pretendPlatform('win32');
  it('登録済みの Bash でも隔離を外す引数を PreToolUse で拒否する', async () => {
    const hook = registeredToolsHook(['Bash']);
    expect(await hookCall(hook, 'Bash', undefined, { dangerouslyDisableSandbox: true })).toMatchObject({
      hookSpecificOutput: { permissionDecision: 'deny' },
    });
  });
  it('全256権限組で一覧、PreToolUse、canUseTool の判定を確認する', async () => {
    const keys = Object.keys(cases[0]!.permissions);
    for (let mask = 0; mask < 256; mask++) {
      const permissions = Object.fromEntries(keys.map((k, i) => [k, Boolean(mask & (1 << i))])) as Permissions;
      for (const consent of [false, true]) {
        const allowed = consent && permissions.runCommands && permissions.readFiles && permissions.readAnywhere;
        const req = request(permissions, { windowsUnsandboxedBash: consent });
        const tools = toolsFor(permissions, req.options);
        expect(tools.includes('Bash')).toBe(allowed);
        const result = await hookCall(registeredToolsHook(tools), 'Bash');
        if (allowed) expect(result).toEqual({});
        else expect(result).toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
        expect(await call(fileAccessPolicy(req), 'Bash')).toMatchObject({ behavior: allowed ? 'allow' : 'deny' });
      }
    }
  });
});

describe('登録されていない道具の拒否（実際の連携・SDK query は呼ばない）', () => {
  it.each(cases.filter((c) => c.backend === 'claude'))(
    '$name: 両入口で拒否し judge に渡さない',
    async ({ usable: permissions }) => {
      const judge = vi.fn().mockResolvedValue({ allow: true, reason: '' });
      const req = request(permissions);
      for (const policy of [fileAccessPolicy(req), checkedPolicy(req, judge, vi.fn())]) {
        for (const tool of EXTERNAL) expect(await call(policy, tool)).toMatchObject({ behavior: 'deny' });
        expect(await call(policy, 'Read', { file_path: join(workspace, 'MEMORY.md') })).toMatchObject({
          behavior: 'allow',
        });
        expect(await call(policy, 'Glob', { pattern: '*.md' })).toMatchObject({ behavior: 'allow' });
        expect(await call(policy, POST_TOOL, { text: 'synthetic' })).toMatchObject({ behavior: 'allow' });
      }
      expect(judge).not.toHaveBeenCalled();
    },
  );

  it.each([{}, { operationCheck: true }, { operationCheck: false }])('全256権限組で拒否: %j', async (options) => {
    const keys: (keyof Permissions)[] = [
      'webSearch',
      'webFetch',
      'readFiles',
      'readAnywhere',
      'writeFiles',
      'writeAnywhere',
      'runCommands',
      'skills',
    ];
    for (let mask = 0; mask < 256; mask++) {
      const permissions = Object.fromEntries(
        keys.map((key, bit) => [key, Boolean(mask & (1 << bit))]),
      ) as unknown as Permissions;
      const sdk = claudeOptions(request(permissions, options), {
        abortController: new AbortController(),
        pluginDir: null,
        onPost: vi.fn(),
        onUsage: vi.fn(),
        executable: 'unused',
      });
      expect(sdk.strictMcpConfig).toBe(true);
      expect(sdk.env?.ENABLE_CLAUDEAI_MCP_SERVERS).toBe('false');
      // Bash はコマンドと読み取りを許した組み合わせ（sandbox が動く OS）でだけ、sandbox を付けて渡す（下で別に確かめる）
      const bash = offersBash(permissions);
      for (const tool of EXTERNAL.filter((name) => !(bash && name === 'Bash')))
        expect(await call(sdk.canUseTool!, tool)).toMatchObject({ behavior: 'deny' });
      expect(sdk.tools).toEqual(bash ? expect.arrayContaining(['Bash']) : expect.not.arrayContaining(['Bash']));
      expect(Boolean(sdk.sandbox?.enabled)).toBe(bash);
      expect(await call(sdk.canUseTool!, 'Bash', { command: 'ls' })).toMatchObject({
        behavior: bash ? 'allow' : 'deny',
      });
      expect(await call(sdk.canUseTool!, 'Bash', { command: 'ls', dangerouslyDisableSandbox: true })).toMatchObject({
        behavior: 'deny',
      });
      const hook = sdk.hooks!.PreToolUse![0]!.hooks[0]!;
      expect(await hookCall(hook, EXTERNAL[0]!)).toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
      if (process.platform === 'darwin' && !permissions.readFiles)
        expect(await hookCall(hook, 'Read')).toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } });
      else expect(await hookCall(hook, 'Read')).toEqual({});
      expect(await hookCall(hook, POST_TOOL, 'sdk')).toEqual({});
      expect(sdk.allowedTools).toContain(POST_TOOL);
    }
  });

  it('投稿と同じ名前でも SDK 以外・出自不明はフックで拒否する', async () => {
    const hook = registeredToolsHook([POST_TOOL]);
    for (const source of ['claudeai', 'user', 'plugin', 'dynamic', 'unknown', undefined]) {
      expect(await hookCall(hook, POST_TOOL, source)).toMatchObject({
        hookSpecificOutput: { permissionDecision: 'deny' },
      });
    }
    expect(await hookCall(hook, POST_TOOL, 'sdk')).toEqual({});
  });

  it('通常の道具はフックで先に許可せず、既存のパス判定へ進める。判定用モデルはすべて拒否する', async () => {
    const permissions = cases.find((c) => c.name === '作業者 / claude')!.usable;
    const tools = toolsFor(permissions);
    for (const tool of tools) expect(await hookCall(registeredToolsHook(tools), tool)).toEqual({});
    const judgeHook = isolatedToolOptions([]).hooks!.PreToolUse![0]!.hooks[0]!;
    for (const tool of [...tools, POST_TOOL, ...EXTERNAL]) {
      expect(await hookCall(judgeHook, tool, 'sdk')).toMatchObject({
        hookSpecificOutput: { permissionDecision: 'deny' },
      });
    }
  });
});
