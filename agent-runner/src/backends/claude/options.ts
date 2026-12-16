// run 要求 → Claude Agent SDK の query() のオプション。

import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { logInfo } from '../../log.ts';
import { EFFORT_OPTION, type RunUsage } from '../../protocol.ts';
import { optionChoice, optionPositiveInt, type RunRequest, type RunContext } from '../types.ts';
import { CHECKED_TOOLS, checkedPolicy, checksOperations } from './check.ts';
import { claudeEnv } from './env.ts';
import { claudeJudge } from './judge.ts';
import { fileAccessHook, fileAccessPolicy } from './permissions.ts';
import { POST_SERVER, POST_TOOL, postServer } from './post.ts';
import { readSkillTool } from './read-skill.ts';
import { claudeSandbox, sandboxSettings } from './sandbox.ts';
import { isolatedToolOptions, toolsFor, READ_SKILL_TOOL } from './tool-policy.ts';
export { toolsFor } from './tool-policy.ts';

export const DEFAULT_MODEL = 'sonnet';
/** Claude Code の推論の深さ（浅い順）。backendOptions の effort はこのどれか */
export const CLAUDE_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

/** パスを扱わないので、確認なしで許すツール（Skill は skills オプションが許す） */
const PATHLESS_TOOLS = new Set(['WebSearch', 'WebFetch']);

/** 1回の実行に固有のもの */
export interface ClaudeRun {
  abortController: AbortController;
  /** スキルを入れたローカルプラグイン（スキルを使わないなら null） */
  pluginDir: string | null;
  /** 投稿ツールで投稿された文章を受け取る */
  onPost: (text: string) => void;
  onUsage: (usage: RunUsage) => void;
  /** 使う Claude Code の実行ファイル（利用者の環境のもの。executable.ts） */
  executable: string;
  onSkillRead?: RunContext['onSkillRead'];
}

function pluginOptions(pluginDir: string | null): Pick<Options, 'plugins' | 'skills'> {
  return {
    plugins: pluginDir === null ? [] : [{ type: 'local', path: pluginDir }],
    ...(pluginDir !== null && process.platform !== 'darwin' ? { skills: 'all' as const } : {}),
  };
}

export function claudeOptions(
  request: RunRequest,
  { abortController, pluginDir, onPost, onUsage, executable, onSkillRead }: ClaudeRun,
): Options {
  const { permissions } = request;
  const maxTurns = optionPositiveInt(request.options, 'maxTurns');
  const tools = toolsFor(permissions);
  // 操作の確認をするなら、Web ページを開くことも canUseTool を通す（judge.ts のモデルに確かめる）
  const checking = checksOperations(request);
  const preApproved = (tool: string) => PATHLESS_TOOLS.has(tool) && !(checking && tool in CHECKED_TOOLS);
  const judge = checking ? claudeJudge(request, executable, abortController.signal, onUsage) : null;
  const guild =
    process.platform === 'darwin' && permissions.skills
      ? [{ name: READ_SKILL_TOOL, tool: readSkillTool(request, abortController.signal, onSkillRead) }]
      : [];
  const guildTools = [POST_TOOL, ...guild.map((item) => item.name)];
  // ファイル道具のパスの判定は、canUseTool が呼ばれない（Claude Code が確認なしで通す）呼び出しにも PreToolUse で適用する
  const isolated = isolatedToolOptions([...tools, ...guildTools], [fileAccessHook(request)]);
  // sandbox の中のコマンドから消す変数は、Claude Code に渡す環境（下の env）と同じものから選ぶ
  const sandbox = claudeSandbox(request, claudeEnv(process.env));
  const settings = sandboxSettings(permissions, isolated.settings);
  return {
    ...isolated,
    ...(settings === undefined ? {} : { settings }),
    // Bash は Claude Code の sandbox の中だけで動かす（sandbox.ts）。Bash を渡さないときは付けない
    ...(sandbox === undefined ? {} : { sandbox }),
    pathToClaudeCodeExecutable: executable,
    cwd: request.workspace,
    additionalDirectories: permissions.readFiles ? request.readableDirs : [],
    model: request.model || DEFAULT_MODEL,
    // 選ばなければ Claude Code の既定（settingSources: [] なので、利用者の Claude Code の設定の深さは使わない）
    effort: optionChoice(request.options, EFFORT_OPTION, CLAUDE_EFFORTS),
    systemPrompt: request.systemPrompt,
    // tools は使える組み込みツールの集合。ファイル操作は canUseTool がパスで判定する
    tools,
    allowedTools: [...tools.filter(preApproved), ...guildTools],
    mcpServers: {
      [POST_SERVER]: postServer(
        onPost,
        guild.map((item) => item.tool),
      ),
    },
    canUseTool: judge ? checkedPolicy(request, judge, onPost) : fileAccessPolicy(request),
    permissionMode: 'default',
    // 作業場所の .claude/settings.json・hooks・CLAUDE.md を読ませない（エージェントが書き換えても次の実行に影響しない）
    settingSources: [],
    ...pluginOptions(pluginDir),
    // 会話の記録は DB が持つので、~/.claude/projects にセッションを残さない
    persistSession: false,
    ...(maxTurns === undefined ? {} : { maxTurns }),
    abortController,
    // Claude Code 自身の認証に要るものだけは残す。この環境を継ぐコマンド道具は渡さない。
    env: { ...claudeEnv(process.env), CLAUDE_AGENT_SDK_CLIENT_APP: 'agent-guild' },
    stderr: (data) => logInfo(`[claude] ${data.trimEnd()}`),
  };
}
