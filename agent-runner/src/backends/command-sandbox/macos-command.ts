import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { SandboxRunOptions } from '../command-sandbox.ts';
import { BackendError } from '../types.ts';
import { runSeatbeltProcess } from './macos-process.ts';
import { macosProfile } from './macos-profile.ts';
import { seatbeltAvailable } from './macos-seatbelt.ts';
import { COMMAND_MAX_CHARS, type CommandScope } from './policy.ts';

type CommandLimits = Pick<SandboxRunOptions, 'timeoutMs' | 'outputLimit' | 'signal'>;

/** Claude と Ollama の macOS コマンドの共通入口。個別の権限プロファイルをそのまま適用する。 */
export function runMacCommand(
  profile: string,
  workspace: string,
  home: string,
  command: string,
  limits: CommandLimits,
): Promise<string> {
  if (process.platform !== 'darwin' || !seatbeltAvailable() || !profile)
    throw new BackendError('unsupported_permission', 'この Mac ではコマンドを隔離できません');
  return runSeatbeltProcess(profile, workspace, '/bin/sh', ['-c', command], home, limits);
}

export async function runMacRoleCommand(
  scope: CommandScope,
  command: string,
  options: SandboxRunOptions,
): Promise<string> {
  if (command.length > COMMAND_MAX_CHARS || command.includes('\0'))
    throw new BackendError('bad_request', `NUL を含まない ${COMMAND_MAX_CHARS} 文字までのコマンドを指定してください`);
  if (scope.network?.mode === 'proxy' || scope.env)
    throw new BackendError('unsupported_permission', 'macOS のコマンドにはネットワーク・追加の環境変数は渡せません');
  options.signal.throwIfAborted();
  if (!seatbeltAvailable()) throw new BackendError('unsupported_permission', 'この Mac ではコマンドを隔離できません');
  // 管理領域内に毎回新しいディレクトリを作る。過去のコマンドが置いたリンクや設定を引き継がない。
  const home = await mkdtemp(join(options.stateDir, 'command-home-'));
  try {
    const cwd = scope.writeOnly && !scope.writable.length ? home : scope.cwd;
    const profile = macosProfile({
      readable: [...scope.readable, ...(scope.writeOnly ? [] : scope.writable), home],
      writable: [...scope.writable, home],
      denied: scope.denied,
      // sh は起動時に PWD と現在地が同じディレクトリかを照合する。
      workingDirectory: cwd,
    });
    return await runMacCommand(profile, cwd, home, command, options);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}
