// Antigravity（Google の agy = Antigravity CLI）。agy の print モードで、専用エージェント（人格と道具の一覧）として話す。
// 既存の gemini.ts（Developer API を直接呼ぶ）とは別。会話と Web 検索だけ: ファイルとコマンドの道具は渡さない
// （agy の囲いの効き方は scripts/agy-sandbox-boundary-probe.py で確かめてから広げる）。渡していない道具の呼び出しを見たら止める。
// 認証は、アプリに保存した Gemini API キー → 保存済みの Google ログイン（Windows。Antigravity のアプリと共有）→ 環境変数のキーの順。
// 利用者の ~/.gemini は使わず、実行ごとに一時 HOME を作る。

import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { credentialStore } from '../credentials/store.ts';
import { errorMessage } from '../log.ts';
import { EFFORT_OPTION } from '../protocol.ts';
import { redact } from './acp/connection.ts';
import {
  AGY_BUILTIN_TOOLS,
  AGY_KEY_ENV,
  AGY_PATH_ENV,
  AGY_SEARCH_TOOL,
  agyEnv,
  agyHome,
  agyPrintArgs,
  findAgy,
  prepareAgyHome,
} from './agy/config.ts';
import { canLogin, openLoginWindow } from './agy/login.ts';
import { runAgyPrint } from './agy/print.ts';
import { probeAccount, type AgyAccount } from './agy/probe.ts';
import { t } from './agy/texts.ts';
import {
  BackendError,
  NO_SETUP,
  classifyErrorText,
  optionChoice,
  type BackendAdapter,
  type BackendProbe,
  type ModelCatalog,
  type RunRequest,
} from './types.ts';

const ID = 'agy';
/** 境界の確認（.github/workflows/agy-sandbox-boundary-check.yml）で使っているモデル */
const DEFAULT_MODEL = 'gemini-4-neon';
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

/** モデルの一覧を聞けないとき（API キーで動かすとき）の一覧 */
const fallbackCatalog = (): ModelCatalog => ({
  defaultModel: DEFAULT_MODEL,
  models: [{ id: DEFAULT_MODEL, label: 'Gemini 4 Neon', description: t('limits'), efforts: [], defaultEffort: null }],
});

/** 直前に確かめた Google ログインの状態と一覧（実行のたびには確かめ直さない） */
let account: AgyAccount | null = null;

type Auth = { key: string | null };

/** 認証の手段。アプリに保存したキーが最優先。保存済みのログインがなければ環境変数のキー。どれもなければ null */
async function resolveAuth(): Promise<Auth | null> {
  const saved = (await credentialStore(ID, 'get'))?.trim();
  if (saved) return { key: saved };
  // 確かめる前（account が null）は、ログインがあるものとして進める（なければ agy が認証の失敗を返す）
  if (canLogin() && account?.signedIn !== false) return { key: null };
  const ambient = process.env[AGY_KEY_ENV]?.trim();
  return ambient ? { key: ambient } : null;
}

const needsAuth = (): string => t(canLogin() ? 'needsLogin' : 'needsKey', { envVar: AGY_KEY_ENV });

async function probe(): Promise<BackendProbe> {
  const executable = findAgy();
  if (executable === null) return { status: 'unavailable', statusMessage: t('notFound', { env: AGY_PATH_ENV }) };
  if ((await credentialStore(ID, 'get'))?.trim())
    return { status: 'ready', statusMessage: t('readyKey'), ...fallbackCatalog() };
  if (canLogin()) {
    // 聞けなかったとき（時間切れなど）は、ログインしていないものとして扱う
    account = await probeAccount(executable).catch(() => ({ signedIn: false, tier: null, catalog: null }));
    if (account.signedIn) {
      const statusMessage = t('readyAccount', { tier: account.tier ?? 'Google' });
      return { status: 'ready', statusMessage, ...(account.catalog ?? fallbackCatalog()) };
    }
  }
  return process.env[AGY_KEY_ENV]?.trim()
    ? { status: 'ready', statusMessage: t('readyKey'), ...fallbackCatalog() }
    : { status: 'needs_auth', statusMessage: needsAuth() };
}

/** agy に渡すモデル名。深さを選べるモデルは「本体-深さ」（agy models が並べる名前）にする */
export function modelSlug(request: Pick<RunRequest, 'model' | 'options'>, catalog: ModelCatalog): string {
  const model = request.model || catalog.defaultModel || DEFAULT_MODEL;
  const spec = catalog.models.find((candidate) => candidate.id === model);
  const usable = EFFORTS.filter((effort) => spec?.efforts.includes(effort));
  const effort = optionChoice(request.options, EFFORT_OPTION, usable) ?? usable.find((e) => e === spec?.defaultEffort);
  return effort ? `${model}-${effort}` : model;
}

/** 実行の前提（agy があるか・画像がないか・認証の手段）を確かめる */
async function preflight(request: RunRequest): Promise<{ executable: string; auth: Auth }> {
  const executable = findAgy();
  if (executable === null) throw new BackendError('internal', t('notFound', { env: AGY_PATH_ENV }));
  if (request.images.length) throw new BackendError('bad_request', t('noImages'));
  const auth = await resolveAuth();
  if (auth === null) throw new BackendError('auth', needsAuth());
  return { executable, auth };
}

async function run(request: RunRequest, context: Parameters<BackendAdapter['run']>[1]): Promise<string> {
  context.signal.throwIfAborted();
  const { executable, auth } = await preflight(request);
  const model = modelSlug(request, (auth.key === null && account?.catalog) || fallbackCatalog());
  const tools = request.permissions.webSearch ? [AGY_SEARCH_TOOL] : [];
  const secrets = auth.key ? [auth.key] : [];
  await mkdir(request.stateDir, { recursive: true });
  const paths = agyHome(await mkdtemp(join(request.stateDir, 'agy-home-')));
  try {
    await prepareAgyHome(paths, { systemPrompt: request.systemPrompt, tools, apiKey: auth.key !== null });
    context.signal.throwIfAborted();
    context.onSkillRead?.(null);
    return await runAgyPrint(
      {
        command: executable,
        args: agyPrintArgs(model),
        env: agyEnv(paths, auth.key),
        // 作業フォルダでは動かさない（agy は作業フォルダの AGENTS.md などを指示として読むため。道具がないので場所は要らない）
        cwd: paths.work,
        prompt: request.prompt,
        model,
        allowedTools: [...AGY_BUILTIN_TOOLS, ...tools],
        secrets,
      },
      context,
    );
  } catch (error) {
    if (error instanceof BackendError || context.signal.aborted) throw error;
    const detail = redact(errorMessage(error), secrets);
    throw new BackendError(classifyErrorText(detail), t('failed', { detail }));
  } finally {
    // 一時 HOME（会話の記録・キャッシュ）は残さない
    await rm(paths.home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

export const agyAdapter: BackendAdapter = {
  info: () => ({
    id: ID,
    label: 'Antigravity',
    // ファイルとコマンドの道具は渡さない。Web 検索は、役割が許したときだけ専用エージェントに渡す
    capabilities: {
      webSearch: true,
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
      apiKey: { envVar: AGY_KEY_ENV },
      login: canLogin() ? { label: t('loginLabel'), waiting: t('loginWaiting') } : null,
    },
  }),
  probe,
  catalog: () => Promise.resolve(fallbackCatalog()),
  run,
  async login(context) {
    const executable = findAgy();
    if (executable === null) throw new BackendError('internal', t('notFound', { env: AGY_PATH_ENV }));
    await openLoginWindow(executable, context);
    if (context.signal.aborted) return;
    if ((await probe()).status !== 'ready') throw new BackendError('auth', t('loginIncomplete'));
  },
};
