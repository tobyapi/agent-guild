// アプリが渡した道具だけを使う。canUseTool を省略する SDK の許可経路にも PreToolUse で適用する。
import type { HookCallback, Options, PermissionResult } from '@anthropic-ai/claude-agent-sdk';
import type { Permissions } from '../../protocol.ts';
import { COMMAND_TOOL } from './command.ts';
import { POST_SERVER, POST_TOOL } from './post.ts';
import { commandMode } from './rules.ts';

const PERMISSION_TOOLS: readonly (readonly [keyof Permissions, readonly string[]])[] = [
  ['webSearch', ['WebSearch']],
  ['webFetch', ['WebFetch']],
  ['readFiles', ['Read', 'Glob', 'Grep']],
  ['writeFiles', ['Write', 'Edit']],
  ['skills', ['Skill']],
];
const MEMORY_TOOLS = ['Read', 'Write', 'Edit'];
export const READ_SKILL_TOOL = `mcp__${POST_SERVER}__read_skill`;
export const WRITE_FILE_TOOL = `mcp__${POST_SERVER}__write_file`;
const REGISTERED_TOOLS = new Set([
  ...PERMISSION_TOOLS.flatMap(([, tools]) => tools),
  // 旧 SDK のファイル道具も従来のパス判定を維持する。通常の tools には追加しない。
  'LS',
  'MultiEdit',
  'NotebookEdit',
  POST_TOOL,
  COMMAND_TOOL,
  WRITE_FILE_TOOL,
  READ_SKILL_TOOL,
]);

/** guild サーバー（アプリが作るプロセス内の MCP）の道具。同じ名前でも、出自が違えば使わせない */
const GUILD_TOOLS = new Set([POST_TOOL, COMMAND_TOOL, WRITE_FILE_TOOL, READ_SKILL_TOOL]);

/**
 * 渡す組み込みツール。コマンドは認証環境を継承する組み込み Bash にはせず、options.ts が guild サーバーに足す。
 */
export function toolsFor(permissions: Permissions): string[] {
  const granted = PERMISSION_TOOLS.flatMap(([permission, tools]) => (permissions[permission] ? [...tools] : []));
  if (process.platform === 'darwin')
    return granted.filter((tool) => tool !== 'Skill' && !(blindWrite(permissions) && ['Write', 'Edit'].includes(tool)));
  return [...granted, ...MEMORY_TOOLS.filter((tool) => !granted.includes(tool))];
}

/** A built-in edit can reveal the prior contents. Use a write-only broker for asymmetric grants. */
export function blindWrite(p: Permissions): boolean {
  return process.platform === 'darwin' && p.writeFiles && (!p.readFiles || (p.writeAnywhere && !p.readAnywhere));
}

/** 名前を完全一致で判定する。MCP サーバー名の接頭辞だけでは許可しない。 */
export function unregisteredToolDenial(toolName: string): PermissionResult | null {
  return REGISTERED_TOOLS.has(toolName)
    ? null
    : { behavior: 'deny', message: 'アプリが登録していない道具は使えません' };
}

/** パスを持たない登録済みの道具。ファイル道具は既存のパス判定へ渡す。 */
export function registeredToolResult(
  toolName: string,
  permissions: Permissions,
  input: Record<string, unknown>,
): PermissionResult | null {
  const denied = unregisteredToolDenial(toolName);
  if (denied) return denied;
  const allowed =
    toolName === POST_TOOL ||
    (toolName === WRITE_FILE_TOOL && blindWrite(permissions)) ||
    (toolName === COMMAND_TOOL && commandMode(permissions) === 'sandbox') ||
    (toolName === 'WebSearch' && permissions.webSearch) ||
    (permissions.skills && toolName === (process.platform === 'darwin' ? READ_SKILL_TOOL : 'Skill'));
  return allowed ? { behavior: 'allow', updatedInput: input } : null;
}

/** 許可を返さず、登録済みの道具は SDK とパス・操作の判定へ進める。 */
export function registeredToolsHook(tools: readonly string[]): HookCallback {
  const offered = new Set(tools);
  return (input) => {
    if (input.hook_event_name !== 'PreToolUse') return Promise.resolve({});
    const trusted =
      !GUILD_TOOLS.has(input.tool_name) ||
      (input.mcp_server?.source === 'sdk' && input.mcp_server.name === POST_SERVER);
    if (offered.has(input.tool_name) && trusted) return Promise.resolve({});
    return Promise.resolve({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse' as const,
        permissionDecision: 'deny' as const,
        permissionDecisionReason: 'アプリが登録していない道具は使えません',
      },
    });
  };
}

/** 通常実行と、道具を一切使わない判定用モデルに同じ抑止を適用する。extraHooks は通常実行のパスの判定（permissions.ts）。 */
export function isolatedToolOptions(
  tools: readonly string[],
  extraHooks: readonly HookCallback[] = [],
): Pick<Options, 'strictMcpConfig' | 'hooks' | 'settings' | 'skills' | 'verbatimPrompts'> {
  return {
    strictMcpConfig: true,
    ...(process.platform === 'darwin'
      ? { verbatimPrompts: true, skills: [], settings: { disableSkillShellExecution: true, autoMemoryEnabled: false } }
      : {}),
    hooks: {
      PreToolUse: [
        {
          hooks: [registeredToolsHook(tools), ...extraHooks],
        },
      ],
    },
  };
}
