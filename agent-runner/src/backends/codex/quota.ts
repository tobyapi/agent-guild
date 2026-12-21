// Codex の利用枠を、公式の App Server（codex app-server --stdio）の JSON-RPC で読む。
// 残量は account/rateLimits/read、今日の実績は account/usage/read。ログインは CLI に任せ、トークンはこちらで読まない
// （通常の実行と同じく、auth.json だけを写した一時の CODEX_HOME で起動する。ChatGPT の内部 API には頼らない）。

import { errorMessage } from '../../log.ts';
import { emptyReading, quotaAccount, redact } from '../../quota/units.ts';
import type { QuotaReading } from '../../protocol-quota.ts';
import { object, type Item } from '../api/json.ts';
import { backendAuthMode, codexAuthEnvironment } from '../auth-mode.ts';
import { withPathDirs } from '../executables.ts';
import { findCodex } from '../codex-runtime/executable.ts';
import { withIsolatedCodexHome } from '../codex-runtime/home.ts';
import { AppServer } from '../codex-runtime/macos-rpc.ts';
import { codexReading, rememberCodexReading } from '../codex-runtime/rate-limits.ts';

const ID = 'codex';

/** 使用量の読み取りでは道具も会話も使わない。利用者の設定・履歴・計測を持ち込まない */
const QUOTA_FLAGS = [
  'cli_auth_credentials_store="file"',
  'history.persistence="none"',
  'analytics.enabled=false',
  'features.apps=false',
  'features.plugins=false',
  'features.hooks=false',
  'features.memories=false',
];

async function initialize(server: AppServer): Promise<void> {
  await server.request('initialize', {
    clientInfo: { name: 'agent_guild', version: '1' },
    capabilities: { experimentalApi: true },
  });
  server.send({ method: 'initialized', params: {} });
}

/** 失敗しても枠の読み取りは止めない（API キーのログインでは日別の実績を取れない） */
async function optional(read: () => Promise<Item>): Promise<Item | null> {
  try {
    return await read();
  } catch {
    return null;
  }
}

async function ask(executable: string, pathDirs: readonly string[], signal: AbortSignal): Promise<QuotaReading> {
  // 通常の実行（codex-runtime.ts の authenticatedProvider）と同じ環境: desktop は OPENAI_API_KEY だけを外す
  const env = await codexAuthEnvironment(process.env);
  return withIsolatedCodexHome(env, async (isolated) => {
    const home = isolated.CODEX_HOME;
    const childEnv = { ...isolated, ...withPathDirs(pathDirs, isolated), HOME: home, XDG_CONFIG_HOME: home };
    const args = ['app-server', '--stdio', ...QUOTA_FLAGS.flatMap((flag) => ['-c', flag])];
    const server = new AppServer(executable, args, home, childEnv);
    signal.addEventListener('abort', server.stop, { once: true });
    try {
      signal.throwIfAborted();
      await initialize(server);
      const account = await server.request('account/read', { refreshToken: false });
      if (account.requiresOpenaiAuth === true && !object(account.account))
        return emptyReading(ID, quotaAccount(ID), 'needs_auth');
      const limits = await server.request('account/rateLimits/read', { excludeResetCreditDetails: true });
      const usage = await optional(() => server.request('account/usage/read', {}));
      return rememberCodexReading(codexReading(quotaAccount(ID), limits, usage, Date.now()));
    } finally {
      signal.removeEventListener('abort', server.stop);
      await server.close();
    }
  });
}

/** API キーの方式には契約の利用枠がない。CLI が見つからなければ表示しない（null） */
export async function readCodexQuota(signal: AbortSignal): Promise<QuotaReading | null> {
  if (backendAuthMode(ID) === 'api') return emptyReading(ID, quotaAccount(ID), 'unsupported');
  const executable = findCodex();
  if (executable === null) return null;
  try {
    return await ask(executable.path, executable.pathDirs, signal);
  } catch (error) {
    if (signal.aborted) throw error;
    return emptyReading(ID, quotaAccount(ID), 'error', redact(errorMessage(error), []));
  }
}
