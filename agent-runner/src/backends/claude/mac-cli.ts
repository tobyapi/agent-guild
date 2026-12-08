import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { BackendError } from '../types.ts';
import { loginCommand } from './login.ts';

const exec = promisify(execFile);
export const MAC_CLI_REQUIREMENT = 'Mac の権限設定を使うには Claude Code 2.1.248 以降が必要です。';

export function supportsVerbatim(version: string): boolean {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:\s|$)/.exec(version.trim());
  if (!match) return false;
  const [major, minor, patch] = match.slice(1).map(Number);
  return major! > 2 || (major === 2 && (minor! > 1 || (minor === 1 && patch! >= 248)));
}

/** Old CLIs silently ignore the flag which keeps app-composed prompts literal. */
export async function requireMacCli(executable: string): Promise<void> {
  if (process.platform !== 'darwin') return;
  const [file, ...args] = loginCommand(executable);
  const version = await exec(file, [...args, '--version'], {
    cwd: '/',
    env: { PATH: process.env.PATH || '/usr/bin:/bin' },
    timeout: 5000,
    maxBuffer: 2048,
  }).then(
    (result) => result.stdout,
    () => '',
  );
  if (!supportsVerbatim(version)) throw new BackendError('unsupported_permission', MAC_CLI_REQUIREMENT);
}
