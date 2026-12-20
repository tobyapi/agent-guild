// Codex CLI がブラウザーで ChatGPT の認証を行い、資格情報を保存するまで待つ。
import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { promisify } from 'node:util';
import { codexNotFound, findCodex, type CodexExecutable } from '../codex-runtime/executable.ts';
import { t } from '../codex-runtime/texts/index.ts';
import { withoutSecrets } from '../agent-env.ts';
import { withPathDirs } from '../executables.ts';
import { BackendError, type LoginContext } from '../types.ts';

export const CAN_LOGIN = process.platform === 'darwin' || process.platform === 'win32';
const exec = promisify(execFile);

function loginCommand(executable: CodexExecutable, args: string[], timeout: number, signal?: AbortSignal) {
  const env = withoutSecrets(process.env, () => false);
  return exec(executable.path, args, {
    cwd: homedir(),
    env: withPathDirs(executable.pathDirs, env) ?? env,
    windowsHide: true,
    timeout,
    signal,
  });
}

export async function hasCodexLogin(executable: CodexExecutable, fileOnly = false): Promise<boolean> {
  try {
    const flags = fileOnly ? ['-c', 'cli_auth_credentials_store="file"'] : [];
    await loginCommand(executable, [...flags, 'login', 'status'], 5000);
    return true;
  } catch {
    return false;
  }
}

export async function loginCodex({ signal }: LoginContext): Promise<void> {
  const executable = findCodex();
  if (executable === null) throw new BackendError('internal', codexNotFound());
  try {
    await loginCommand(executable, ['login'], 300_000, signal);
  } catch {
    // 子プロセスの出力には認証用の URL が含まれるため、表示やログには渡さない。
    throw new BackendError('auth', t('loginFailed'));
  }
}
