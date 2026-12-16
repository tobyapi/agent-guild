// Claude の内蔵 Bash を、Claude Code の sandbox（Claude Agent SDK の sandbox オプション）で囲う。
// macOS・Linux は Claude Code の sandbox に任せる。囲いが使えなければ止める
// （failIfUnavailable）。囲いの外で動かす抜け道（dangerouslyDisableSandbox）も閉じる（allowUnsandboxedCommands: false）。
// Claude Code の sandbox は macOS・Linux・WSL2 だけで動く（https://code.claude.com/docs/en/sandboxing）。
// Windows ネイティブでは、エージェントごとに明示した場合のみ隔離なしの Git Bash を使う。

import type { Options, Settings } from '@anthropic-ai/claude-agent-sdk';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { WINDOWS_BASH_OPTION, type Permissions } from '../../protocol.ts';
import { isSecretName } from '../agent-env.ts';
import { secretRoots } from '../secret-roots.ts';
import type { RunRequest } from '../types.ts';

/** sandbox の中から必ず隠す Claude の認証の変数（環境にあってもなくても並べる） */
const CLAUDE_AUTH_VARS = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'];

/** Claude Code の sandbox が動く OS か（Windows ネイティブは非対応） */
export function bashSupported(platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'darwin' || platform === 'linux';
}

/** 内蔵 Bash を渡すか。コマンドの許可と、作業場所の読み取り（コマンドは作業場所を読める）が前提 */
export function offersBash(
  permissions: Pick<Permissions, 'runCommands' | 'readFiles' | 'readAnywhere'>,
  platform: NodeJS.Platform = process.platform,
  options: Readonly<Record<string, unknown>> = {},
): boolean {
  if (!permissions.runCommands || !permissions.readFiles) return false;
  if (platform === 'win32') return permissions.readAnywhere && options[WINDOWS_BASH_OPTION] === true;
  return bashSupported(platform);
}

/** Claude 自身の設定と認証の場所（~/.claude と ~/.claude.json、CLAUDE_CONFIG_DIR） */
export function claudeHomeRoots(env: NodeJS.ProcessEnv = process.env): string[] {
  const home = homedir();
  return [join(home, '.claude'), join(home, '.claude.json'), ...(env.CLAUDE_CONFIG_DIR ? [env.CLAUDE_CONFIG_DIR] : [])];
}

/** sandbox の中のコマンドから隠す環境変数（Claude Code に渡す環境のうち、秘密らしい名前のもの） */
export function deniedEnvVars(env: Record<string, string>): string[] {
  return [...new Set([...CLAUDE_AUTH_VARS, ...Object.keys(env).filter(isSecretName)])].sort();
}

/**
 * query() の sandbox オプション。Bash を渡さないときは付けない。
 * - 書き込み: Claude Code の既定（作業場所＝cwd と $TMPDIR）から、読み取り用に足した readableDirs を外す。
 *   書き込みを許していなければ作業場所にも書かせない（MEMORY.md は Write の道具で書く）。
 *   作業場所の外への書き込み（writeAnywhere）はファイルの道具だけで行い、コマンドには開かない。
 * - 読み取り: Claude の設定・認証と、既知の秘密の場所（secret-roots.ts）を隠す。
 * - 通信: Web 閲覧を許していなければ、許可リストを空にして必ず拒否する（strictAllowlist）。
 * - 環境変数: 秘密らしい変数は credentials.envVars で消す。
 */
export function claudeSandbox(
  request: Pick<RunRequest, 'permissions' | 'workspace' | 'readableDirs'>,
  env: Record<string, string>,
  platform: NodeJS.Platform = process.platform,
  processEnv: NodeJS.ProcessEnv = process.env,
): Options['sandbox'] | undefined {
  const { permissions, workspace, readableDirs } = request;
  if (!bashSupported(platform) || !offersBash(permissions, platform)) return undefined;
  return {
    enabled: true,
    failIfUnavailable: true,
    allowUnsandboxedCommands: false,
    autoAllowBashIfSandboxed: false,
    enableWeakerNestedSandbox: false,
    excludedCommands: [],
    filesystem: {
      denyWrite: [...readableDirs, ...(permissions.writeFiles ? [] : [workspace])],
      denyRead: [...claudeHomeRoots(processEnv), ...secretRoots(processEnv)],
    },
    network: permissions.webFetch ? {} : { allowedDomains: [], strictAllowlist: true },
    credentials: {
      envVars: deniedEnvVars(env).map((name) => ({ name, mode: 'deny' as const })),
    },
  };
}

/** 認証の環境を足したあとの env から、隠す変数を選び直す（ほかの設定は変えない） */
export function withDeniedEnv(
  sandbox: NonNullable<Options['sandbox']>,
  env: Record<string, string | undefined>,
): NonNullable<Options['sandbox']> {
  const defined = Object.fromEntries(
    Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  return {
    ...sandbox,
    credentials: {
      ...sandbox.credentials,
      envVars: deniedEnvVars(defined).map((name) => ({ name, mode: 'deny' as const })),
    },
  };
}

/** 作業場所の外を読ませない役割では、コマンドの読み取りも作業場所（と readableDirs）に絞る */
export function sandboxSettings(
  permissions: Pick<Permissions, 'runCommands' | 'readFiles' | 'readAnywhere'>,
  base: Options['settings'],
  platform: NodeJS.Platform = process.platform,
): Options['settings'] {
  if (!offersBash(permissions, platform) || permissions.readAnywhere) return base;
  const settings: Settings = typeof base === 'object' && base !== null ? base : {};
  return {
    ...settings,
    permissions: { ...(settings.permissions ?? {}), blockReadsOutsideWorkingDirectories: true },
  };
}
