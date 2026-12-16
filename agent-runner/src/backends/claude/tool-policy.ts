// アプリが渡した道具だけを使う。canUseTool を省略する SDK の許可経路にも PreToolUse で適用する。
import type { HookCallback, Options, PermissionResult } from '@anthropic-ai/claude-agent-sdk';
import type { Permissions } from '../../protocol.ts';
import { isJsonObject } from '../../line-parser.ts';
import { POST_SERVER, POST_TOOL } from './post.ts';
import { offersBash } from './sandbox.ts';

const PERMISSION_TOOLS: readonly (readonly [keyof Permissions, readonly string[]])[] = [
  ['webSearch', ['WebSearch']],
  ['webFetch', ['WebFetch']],
  ['readFiles', ['Read', 'Glob', 'Grep']],
  ['writeFiles', ['Write', 'Edit']],
  ['skills', ['Skill']],
];
const MEMORY_TOOLS = ['Read', 'Write', 'Edit'];
export const READ_SKILL_TOOL = `mcp__${POST_SERVER}__read_skill`;
const REGISTERED_TOOLS = new Set([
  ...PERMISSION_TOOLS.flatMap(([, tools]) => tools),
  // 旧 SDK のファイル道具も従来のパス判定を維持する。通常の tools には追加しない。
  'LS',
  'MultiEdit',
  'NotebookEdit',
  'Bash',
  POST_TOOL,
  READ_SKILL_TOOL,
]);

/** guild サーバー（アプリが作るプロセス内の MCP）の道具。同じ名前でも、出自が違えば使わせない */
const GUILD_TOOLS = new Set([POST_TOOL, READ_SKILL_TOOL]);

/** Bash の提供条件は canUseTool と共通。Windows は追加の同意が必要。 */
export function toolsFor(permissions: Permissions, options: Readonly<Record<string, unknown>> = {}): string[] {
  const granted = [
    ...PERMISSION_TOOLS.flatMap(([permission, tools]) => (permissions[permission] ? [...tools] : [])),
    ...(offersBash(permissions, process.platform, options) ? ['Bash'] : []),
  ];
  if (process.platform === 'darwin')
    return granted.filter((tool) => tool !== 'Skill' && !(blindWrite(permissions) && ['Write', 'Edit'].includes(tool)));
  return [...granted, ...MEMORY_TOOLS.filter((tool) => !granted.includes(tool))];
}

/** A built-in edit can reveal the prior contents. */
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
  options: Readonly<Record<string, unknown>>,
): PermissionResult | null {
  const denied = unregisteredToolDenial(toolName);
  if (denied) return denied;
  if (toolName === 'Bash')
    return offersBash(permissions, process.platform, options) && input.dangerouslyDisableSandbox !== true
      ? { behavior: 'allow', updatedInput: input }
      : { behavior: 'deny', message: 'このコマンドは許可されていません' };
  const allowed =
    toolName === POST_TOOL ||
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
    const blockedBash =
      input.tool_name === 'Bash' &&
      (!isJsonObject(input.tool_input) || input.tool_input.dangerouslyDisableSandbox === true);
    if (offered.has(input.tool_name) && trusted && !blockedBash) return Promise.resolve({});
    return Promise.resolve({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse' as const,
        permissionDecision: 'deny' as const,
        permissionDecisionReason: blockedBash
          ? 'このコマンドは許可されていません'
          : 'アプリが登録していない道具は使えません',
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
    // Windows の同意は Bash ツール専用。スキル本文のコマンドは同意の有無にかかわらず展開しない。
    ...(process.platform === 'win32' ? { settings: { disableSkillShellExecution: true } } : {}),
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
