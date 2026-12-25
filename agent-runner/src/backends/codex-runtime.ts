import { Codex, type CodexOptions } from '@openai/codex-sdk';
import { errorMessage } from '../log.ts';
import { quotaAccount } from '../quota/units.ts';
import type { Item } from './api/json.ts';
import { observeCodexRateLimits } from './codex-runtime/rate-limits.ts';
import { codexError, EventReader } from './codex-runtime/events.ts';
import { codexNotFound, findCodex } from './codex-runtime/executable.ts';
import { withIsolatedCodexHome } from './codex-runtime/home.ts';
import { macChatUnenforceable, macCodexUnenforceable, runMacChat } from './codex-runtime/macos-chat.ts';
import { codexCatalog } from './codex-runtime/models.ts';
import { installCodexSkills } from './codex-runtime/skills.ts';
import { t } from './codex-runtime/texts/index.ts';
import {
  accessProgramOf,
  codexConfig,
  MAX_SYSTEM_PROMPT_LENGTH,
  threadInput,
  threadOptions,
  unenforceableReason,
} from './codex-runtime/options.ts';
import { withPathDirs } from './executables.ts';
import { codexAuthEnvironment } from './auth-mode.ts';
import { BackendError, rejectUnenforceable, type ModelCatalog, type RunContext, type RunRequest } from './types.ts';

export interface CodexProvider {
  label: string;
  /** per-run は利用者の設定を隔離する。provider はアプリが専用 CODEX_HOME を管理するプロバイダー用。 */
  home: 'per-run' | 'provider';
  config: NonNullable<CodexOptions['config']>;
  env: Record<string, string>;
  catalog: ModelCatalog;
  failure: (detail: string) => BackendError;
  /** 実行中に届いた account/rateLimits/updated（Codex 本体だけ。Muse など別のアカウントのプロバイダーは持たない） */
  onRateLimits?: (params: Item) => void;
}

function defaultProvider(): CodexProvider {
  const env = Object.fromEntries(
    Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
  return {
    label: 'Codex',
    home: 'per-run',
    config: {},
    catalog: codexCatalog(),
    env,
    failure: codexError,
    onRateLimits: (params) => observeCodexRateLimits(params, quotaAccount('codex')),
  };
}

async function authenticatedProvider(provider: CodexProvider): Promise<CodexProvider> {
  if (provider.home === 'provider') return provider;
  try {
    return { ...provider, env: await codexAuthEnvironment(provider.env) };
  } catch {
    throw new BackendError('auth', t('needsApiKey'));
  }
}

/**
 * Mac で app-server 経路（読み取り専用。runMacChat）を使うか（案C）。コマンドか書き込みを許した Codex だけが、
 * Windows・Linux と同じ SDK 経路（下の runCodex の後半）で動く。Muse と、読み取り専用のリクエストは app-server 経路で動く。
 */
export function usesMacChat(request: RunRequest, platform: NodeJS.Platform = process.platform): boolean {
  const { runCommands, writeFiles } = request.permissions;
  return platform === 'darwin' && (request.backend !== 'codex' || !(runCommands || writeFiles));
}

/** 実行前に拒否する理由。app-server 経路は読み取り専用、SDK 経路は Windows・Linux と同じ判定（Mac は外への書き込みも拒否） */
function unenforceable(request: RunRequest, macChat: boolean): string | null {
  if (macChat) return macChatUnenforceable(request);
  const reason = unenforceableReason(request.permissions);
  return reason ?? (process.platform === 'darwin' ? macCodexUnenforceable(request) : null);
}

export async function runCodex(
  request: RunRequest,
  context: RunContext,
  provider = defaultProvider(),
): Promise<string> {
  const { signal, onActivity, onPost, onUsage } = context;
  provider = await authenticatedProvider(provider);
  const macChat = usesMacChat(request);
  rejectUnenforceable(provider.label, unenforceable(request, macChat));
  if (request.systemPrompt.length > MAX_SYSTEM_PROMPT_LENGTH) {
    throw new BackendError('bad_request', t('systemPromptTooLong', { max: MAX_SYSTEM_PROMPT_LENGTH }));
  }
  signal.throwIfAborted();
  const executable = findCodex();
  if (executable === null) throw new BackendError('internal', codexNotFound());
  if (macChat) return runMacChat(request, context, provider, executable);
  // SDK 経路。失敗しても、権限を広げたり app-server 経路に切り替えたりして再試行しない
  const options = threadOptions(request, provider.catalog);
  signal.throwIfAborted();
  try {
    await installCodexSkills(request.workspace, request.skills);
    signal.throwIfAborted();
    const execute = async (env: Record<string, string>): Promise<string> => {
      const codex = new Codex({
        config: { ...provider.config, ...codexConfig(request) },
        codexPathOverride: executable.path,
        ...(provider.home === 'per-run' && env.OPENAI_API_KEY ? { apiKey: env.OPENAI_API_KEY } : {}),
        env: withPathDirs(executable.pathDirs, env) ?? env,
      });
      if (options.model) onUsage({ model: options.model });
      const thread = codex.startThread(options);
      const cyberAccessProgram = accessProgramOf(request, provider.catalog);
      const { events } = await thread.runStreamed(threadInput(request), {
        signal,
        ...(cyberAccessProgram === undefined ? {} : { cyberAccessProgram }),
      });
      const reader = new EventReader(onActivity, onPost, provider.failure, onUsage);
      for await (const event of events) reader.read(event);
      return reader.finalText;
    };
    return provider.home === 'per-run'
      ? await withIsolatedCodexHome(provider.env, execute)
      : await execute(provider.env);
  } catch (error) {
    if (error instanceof BackendError || signal.aborted) throw error;
    throw provider.failure(errorMessage(error));
  }
}
