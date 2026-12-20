// Codex の状態の確認: Codex CLI が入っているか（executable.ts）と、認証の手段があるか。
// macOS・Windows は隔離した実行で使えるファイル式の認証を確認する。ほかの OS は資格情報の存在だけを見る。

import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileExists } from '../environment.ts';
import type { BackendProbe } from '../types.ts';
import { codexNotFound, findCodex, type CodexExecutable } from '../codex-runtime/executable.ts';
import { incompatible, macCliAvailable } from '../codex-runtime/macos-config.ts';
import { t } from '../codex-runtime/texts/index.ts';
import { CAN_LOGIN, hasCodexLogin } from './login.ts';
import { backendAuthMode } from '../auth-mode.ts';
import { apiKeyEnvironment } from '../../credentials/store.ts';

export async function probeCodex(): Promise<BackendProbe> {
  const executable = findCodex();
  if (executable === null) return { status: 'unavailable', statusMessage: codexNotFound() };
  if (!(await macCliAvailable(executable.path)))
    return { status: 'unavailable', statusMessage: incompatible().message };
  if (backendAuthMode('codex') === 'api') {
    const env = await apiKeyEnvironment('codex', 'OPENAI_API_KEY');
    return env.OPENAI_API_KEY?.trim()
      ? { status: 'ready', statusMessage: '' }
      : { status: 'needs_auth', statusMessage: t('needsApiKey') };
  }
  return desktopLogin(executable);
}

async function desktopLogin(executable: CodexExecutable): Promise<BackendProbe> {
  if (process.env.CODEX_API_KEY?.trim()) return { status: 'ready', statusMessage: '' };
  const codexHome = process.env.CODEX_HOME || join(homedir(), '.codex');
  const hasFile = await fileExists(join(codexHome, 'auth.json'));
  const signedIn = hasFile && (!CAN_LOGIN || (await hasCodexLogin(executable, true)));
  if (signedIn) return { status: 'ready', statusMessage: '' };
  if (CAN_LOGIN && (await hasCodexLogin(executable)))
    return { status: 'needs_auth', statusMessage: t('needsFileLogin') };
  return {
    status: 'needs_auth',
    statusMessage: CAN_LOGIN ? t('needsLogin') : t('needsLoginTerminal'),
  };
}
