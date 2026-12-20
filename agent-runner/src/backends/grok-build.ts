// Grok Build（xAI のコーディングエージェント CLI「grok」）。ACP（grok agent stdio）で話す。
// 既存の grok.ts（xAI の API を直接呼ぶ）とは別。この版は会話だけ: 道具を呼んだら実行を止め、権限の問い合わせは断る
// （道具の囲いの効き方を実機で確かめてから広げる）。人格とルールは、CLI の既定のシステムプロンプトと置き換える。
// モデルは grok が申告する一覧から選び、ACP のセッションの設定で固定する。会話のセッションと発言の履歴は終わったら消す。
// 認証は、アプリに保存した xAI の API キー → 保存済みのログイン（grok login）→ 環境変数のキーの順。

import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { redact } from './acp/connection.ts';
import { runAcpTurn } from './acp/turn.ts';
import { credentialStore } from '../credentials/store.ts';
import { errorMessage } from '../log.ts';
import {
  AUTH_API_KEY,
  AUTH_CACHED,
  GROK_BUILD_ARGS,
  GROK_BUILD_FORGET,
  GROK_BUILD_KEY_ENV,
  GROK_BUILD_PATH_ENV,
  findGrokBuild,
  grokBuildEnv,
  grokBuildSystemPrompt,
  isGrokBuild,
  removePromptHistory,
} from './grok-build/config.ts';
import { canLogin, openLoginWindow } from './grok-build/login.ts';
import { probeAccount, type GrokBuildAccount } from './grok-build/probe.ts';
import { t } from './grok-build/texts.ts';
import {
  BackendError,
  NO_SETUP,
  classifyErrorText,
  type BackendAdapter,
  type BackendProbe,
  type RunRequest,
} from './types.ts';

const ID = 'grok-build';
const LABEL = 'Grok Build';

interface Auth {
  key: string | null;
  /** 使う認証方式の候補（先のものを優先する） */
  methods: string[];
}

/** 認証の手段。アプリに保存したキーが最優先。なければ保存済みのログイン、その次に環境変数のキー */
async function resolveAuth(): Promise<Auth> {
  const saved = (await credentialStore(ID, 'get'))?.trim();
  if (saved) return { key: saved, methods: [AUTH_API_KEY, AUTH_CACHED] };
  const ambient = process.env[GROK_BUILD_KEY_ENV]?.trim() || null;
  return { key: ambient, methods: [AUTH_CACHED, AUTH_API_KEY] };
}

const needsAuth = (): BackendProbe => ({
  status: 'needs_auth',
  statusMessage: t(canLogin() ? 'needsLogin' : 'needsAuth', { envVar: GROK_BUILD_KEY_ENV }),
});

/** 使える状態の説明。grok が警告を出していれば添える（Cursor のログインの既定のモデルでは人格が効かない、など） */
function readyMessage({ method, warning }: GrokBuildAccount): string {
  const ready = t(method === AUTH_API_KEY ? 'readyKey' : 'readyLogin');
  return warning ? t('readyWithWarning', { ready, warning }) : ready;
}

async function probe(): Promise<BackendProbe> {
  const executable = findGrokBuild();
  if (executable === null) return { status: 'unavailable', statusMessage: t('notFound', { env: GROK_BUILD_PATH_ENV }) };
  if (!(await isGrokBuild(executable)))
    return { status: 'unavailable', statusMessage: t('notGrokBuild', { env: GROK_BUILD_PATH_ENV }) };
  const auth = await resolveAuth();
  try {
    const account = await probeAccount(executable, grokBuildEnv(auth.key), auth.methods);
    if (account.method === null) return needsAuth();
    return { status: 'ready', statusMessage: readyMessage(account), ...account.catalog };
  } catch (error) {
    if (error instanceof BackendError && error.code === 'auth') return needsAuth();
    const detail = redact(errorMessage(error), auth.key ? [auth.key] : []);
    return { status: 'unavailable', statusMessage: t('probeFailed', { detail }) };
  }
}

async function run(request: RunRequest, context: Parameters<BackendAdapter['run']>[1]): Promise<string> {
  context.signal.throwIfAborted();
  const executable = findGrokBuild();
  if (executable === null) throw new BackendError('internal', t('notFound', { env: GROK_BUILD_PATH_ENV }));
  if (request.images.length) throw new BackendError('bad_request', t('noImages'));
  const auth = await resolveAuth();
  const secrets = auth.key ? [auth.key] : [];
  const env = grokBuildEnv(auth.key);
  await mkdir(request.stateDir, { recursive: true });
  // 作業フォルダでは動かさない（grok は作業フォルダの AGENTS.md などを指示として読むため。道具がないので場所は要らない）
  const cwd = await mkdtemp(join(request.stateDir, 'grok-build-'));
  try {
    context.onSkillRead?.(null);
    const text = await runAcpTurn(
      { command: executable, args: [...GROK_BUILD_ARGS], env, cwd },
      {
        label: LABEL,
        workspace: cwd,
        authMethods: auth.methods,
        authMeta: { headless: true },
        // 選んだモデルをセッションの設定で固定する。選んでいなければ grok の既定のまま
        model: request.model || null,
        sessionMeta: { systemPromptOverride: grokBuildSystemPrompt(request.systemPrompt) },
        forgetSession: GROK_BUILD_FORGET,
        prompt: request.prompt,
        secrets,
        toolBlocked: t('toolBlocked'),
      },
      context,
    );
    return text.trim();
  } catch (error) {
    if (error instanceof BackendError || context.signal.aborted) throw error;
    const detail = redact(errorMessage(error), secrets);
    throw new BackendError(classifyErrorText(detail), t('failed', { detail }));
  } finally {
    await rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    await removePromptHistory(cwd, env);
  }
}

export const grokBuildAdapter: BackendAdapter = {
  info: () => ({
    id: ID,
    label: LABEL,
    // この版は会話だけ。道具（ファイル・コマンド・Web）は渡さず、使おうとしたら止める
    capabilities: {
      webSearch: false,
      webFetch: false,
      readFiles: false,
      readAnywhere: false,
      writeFiles: false,
      writeAnywhere: false,
      runCommands: false,
      skills: false,
    },
    options: [],
    permissionRules: [],
    leakRisks: [],
    unrestricted: [],
    midRunPost: null,
    toolsOption: null,
    local: false,
    frameGeneration: false,
    setup: {
      ...NO_SETUP,
      manualCli: { binary: 'grok', docsUrl: 'https://docs.grok.com/build/overview', loginCommand: 'grok login' },
      apiKey: { envVar: GROK_BUILD_KEY_ENV, issuer: 'xAI', url: 'https://console.x.ai/team/default/api-keys' },
      login: canLogin() ? { label: t('loginLabel'), waiting: t('loginWaiting') } : null,
    },
  }),
  // モデルの一覧は状態の確認（probe）でセッションを作って読む
  probe,
  run,
  async login(context) {
    const executable = findGrokBuild();
    if (executable === null) throw new BackendError('internal', t('notFound', { env: GROK_BUILD_PATH_ENV }));
    await openLoginWindow(executable, context);
    if (context.signal.aborted) return;
    if ((await probe()).status !== 'ready') throw new BackendError('auth', t('loginIncomplete'));
  },
};
