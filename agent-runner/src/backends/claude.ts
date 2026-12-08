// Claude Agent SDK のアダプタ。権限は使えるツールの集合と canUseTool（パスの判定）で守り、
// スキルは stateDir に作るローカルプラグインで渡す。作業場所の設定ファイルは読ませない（settingSources: []）。
// Claude Code は利用者の環境に入っているものを使う（claude/executable.ts）。

import { query } from '@anthropic-ai/claude-agent-sdk';
import { errorMessage } from '../log.ts';
import { commandSandboxReady, prepareCommandSandbox } from './command-sandbox.ts';
import { COMMAND_NETWORK_CHOICES, COMMAND_NETWORK_OPTION } from './command-sandbox/role-command.ts';
import { OPERATION_CHECK_OPTION } from './claude/check.ts';
import { claudeNotFound, findClaude } from './claude/executable.ts';
import { claudePrompt } from './claude/input.ts';
import { CAN_LOGIN, openLoginWindow } from './claude/login.ts';
import { consumeMessages } from './claude/messages.ts';
import { claudeCatalog } from './claude/models.ts';
import { claudeOptions } from './claude/options.ts';
import { LEAK_RISKS, permissionRules, STRICT_PERMISSION_RULES, unenforceableReason } from './claude/rules.ts';
import { requireMacCli } from './claude/mac-cli.ts';
import { writeSkillPlugin } from './claude/plugin.ts';
import { probeClaude } from './claude/probe.ts';
import { t } from './claude/texts/index.ts';
import { claudeAuthEnvironment } from './auth-mode.ts';
import {
  BackendError,
  NO_SETUP,
  classifyErrorText,
  rejectUnenforceable,
  type BackendAdapter,
  type BackendDescriptor,
  type LoginContext,
  type RunContext,
  type RunRequest,
} from './types.ts';

/** 画面に出る文字列は、呼んだ時点の言語で作る */
const info = (): Omit<BackendDescriptor, 'permissionRules'> => ({
  id: 'claude',
  label: 'Claude',
  capabilities: {
    webSearch: true,
    webFetch: true,
    readFiles: true,
    readAnywhere: true,
    writeFiles: true,
    writeAnywhere: true,
    runCommands: true,
    skills: true,
  },
  options: [
    {
      key: 'maxTurns',
      label: t('maxTurnsLabel'),
      description: t('maxTurnsDescription'),
      type: 'number',
      choices: [],
      default: null,
    },
    {
      key: OPERATION_CHECK_OPTION,
      label: t('operationCheckLabel'),
      description: t('operationCheckDescription'),
      type: 'boolean',
      choices: [],
      default: true,
    },
    ...(process.platform === 'darwin'
      ? []
      : [
          {
            // 信頼モード（作業者の役割でだけ効く。判定は command-sandbox/role-command.ts）
            key: COMMAND_NETWORK_OPTION,
            label: t('commandNetworkLabel'),
            description: t('commandNetworkDescription'),
            type: 'select' as const,
            choices: [...COMMAND_NETWORK_CHOICES],
            default: 'off',
          },
        ]),
  ],
  leakRisks: LEAK_RISKS.map((risk) => [...risk]),
  unrestricted: [],
  midRunPost: 'tool',

  toolsOption: null,
  local: false,
  frameGeneration: false,
  setup: {
    ...NO_SETUP,
    apiKey: { envVar: 'ANTHROPIC_API_KEY' },
    install: {
      cli: 'Claude Code',
      publisher: 'Anthropic',
      scriptUrl: 'https://claude.ai/install.sh',
      shell: '/bin/bash',
      binary: 'claude',
      env: {},
      docsUrl: 'https://code.claude.com/docs/ja/quickstart',
      loginCommand: 'claude auth login',
    },
    login: CAN_LOGIN ? { label: t('loginLabel'), waiting: t('loginWaiting') } : null,
  },
});

async function run(
  request: RunRequest,
  { signal, onActivity, onPost, onUsage, onSkillRead }: RunContext,
): Promise<string> {
  await prepareCommandSandbox();
  rejectUnenforceable('Claude', unenforceableReason(request.permissions));
  const executable = findClaude();
  if (executable === null) throw new BackendError('internal', claudeNotFound());
  await requireMacCli(executable);
  const abortController = new AbortController();
  if (signal.aborted) abortController.abort();
  else signal.addEventListener('abort', () => abortController.abort(), { once: true });
  try {
    const pluginDir =
      process.platform !== 'darwin' && request.permissions.skills
        ? await writeSkillPlugin(request.stateDir, request.skills)
        : null;
    const options = claudeOptions(request, { abortController, pluginDir, onPost, onUsage, onSkillRead, executable });
    options.env = await claudeAuthEnvironment(options.env ?? {});
    const prompt = await claudePrompt(request.prompt, request.images);
    if (options.model) onUsage({ model: options.model });
    return await consumeMessages(query({ prompt, options }), onActivity, onUsage, options.maxTurns);
  } catch (error) {
    if (error instanceof BackendError || signal.aborted) throw error;
    const detail = errorMessage(error);
    throw new BackendError(classifyErrorText(detail), t('runFailed', { detail }));
  }
}

/** ログインの窓が閉じたら状態を確かめ、ログインできていなければ失敗にする */
async function login(context: LoginContext): Promise<void> {
  await openLoginWindow(context);
  if (context.signal.aborted) return;
  const { status } = await probeClaude();
  if (status !== 'ready') {
    throw new BackendError('auth', t('loginIncomplete'));
  }
}

export const claudeAdapter: BackendAdapter = {
  // コマンドは、アプリ側の隔離を使えると確かめた PC でだけ提供する。Claude Code 内蔵の Bash には戻さない。
  info: () => {
    const descriptor = info();
    return {
      ...descriptor,
      capabilities: { ...descriptor.capabilities, runCommands: commandSandboxReady() },
      permissionRules:
        process.platform === 'darwin'
          ? [
              ...permissionRules(),
              { when: 'readAnywhere', requires: ['readFiles'] },
              ...(commandSandboxReady()
                ? []
                : STRICT_PERMISSION_RULES.filter((r) => r.when === 'writeFiles' || r.when === 'writeAnywhere')),
            ]
          : permissionRules(),
      strictPermissionRules: process.platform === 'darwin' && commandSandboxReady() ? [] : STRICT_PERMISSION_RULES,
      legacyReadWithOutsideWrite: process.platform !== 'darwin',
    };
  },
  // コマンドの隔離が使えるかを先に確かめる（info() の capabilities が、この結果を使う）
  probe: async () => {
    await prepareCommandSandbox();
    return probeClaude();
  },
  catalog: claudeCatalog,
  run,
  login,
};
