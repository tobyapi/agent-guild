// Antigravity（Google の agy = Antigravity CLI）。agy の print モードで、専用エージェント（人格と道具の一覧）として話す。
// 既存の gemini.ts（Developer API を直接呼ぶ）とは別。会話・Web 検索・作業場所のファイルを読むことだけ: 書く道具・
// コマンド・skills は渡さない。守りは agy 自身の設定（作業場所の外は触らない・書く/コマンドは deny）とアプリの見張り
// （渡していない道具・作業場所の外を読む道具を見たら止める）の2段。OS の囲いは使わない。
// 認証は、アプリに保存した Gemini API キー → 保存済みの Google ログイン（Windows・macOS。Antigravity のアプリと共有）→ 環境変数のキーの順。
// 利用者の ~/.gemini は使わず、実行ごとに一時 HOME を作る（macOS のログインは、一時 HOME に置くキーチェーンへのリンクで読む）。

import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { credentialStore } from '../credentials/store.ts';
import { errorMessage } from '../log.ts';
import { EFFORT_OPTION, type QuotaReading } from '../protocol.ts';
import { emptyReading, quotaAccount } from '../quota/units.ts';
import { redact } from './acp/connection.ts';
import {
  AGY_BUILTIN_TOOLS,
  AGY_KEY_ENV,
  AGY_PATH_ENV,
  AGY_READ_TOOL,
  AGY_SEARCH_TOOL,
  agyEnv,
  agyHome,
  agyPrintArgs,
  findAgy,
  prepareAgyHome,
} from './agy/config.ts';
import { readAgyUsage } from './agy/usage-read.ts';
import { releaseLoginKeychain, shareLoginKeychain } from './agy/keychain.ts';
import { canLogin, openLoginWindow, usesSavedLogin } from './agy/login.ts';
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
  if (usesSavedLogin() && account?.signedIn !== false) return { key: null };
  const ambient = process.env[AGY_KEY_ENV]?.trim();
  return ambient ? { key: ambient } : null;
}

/** 認証の案内（ログインの窓を開ける OS・アプリでログインする OS・キーだけの OS） */
const needsAuth = (): string =>
  t(canLogin() ? 'needsLogin' : usesSavedLogin() ? 'needsLoginApp' : 'needsKey', { envVar: AGY_KEY_ENV });

async function probe(): Promise<BackendProbe> {
  const executable = findAgy();
  if (executable === null) return { status: 'unavailable', statusMessage: t('notFound', { env: AGY_PATH_ENV }) };
  if ((await credentialStore(ID, 'get'))?.trim())
    return { status: 'ready', statusMessage: t('readyKey'), ...fallbackCatalog() };
  if (usesSavedLogin()) {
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

/** 利用枠（`agy usage --json`。モデルは呼ばない）。agy が見つからなければ表示しない。認証の手段がなければログインが要る */
async function readQuota(signal: AbortSignal): Promise<QuotaReading | null> {
  const executable = findAgy();
  if (executable === null) return null;
  const auth = await resolveAuth();
  if (auth === null) return emptyReading(ID, quotaAccount(ID), 'needs_auth');
  return readAgyUsage({ executable, key: auth.key, account: quotaAccount(ID) }, signal);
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

/** 専用エージェントに渡す道具と、読ませる作業場所（実際のパス。読み取りを許していなければ null） */
async function toolGrants(request: RunRequest): Promise<{ tools: string[]; workspace: string | null }> {
  const { webSearch, readFiles } = request.permissions;
  const tools = [...(webSearch ? [AGY_SEARCH_TOOL] : []), ...(readFiles ? [AGY_READ_TOOL] : [])];
  // 読ませるのは作業場所だけ（実際のパスで比べる。PC 全体の読み取り readAnywhere はこの版では申告しない）
  const workspace = readFiles ? await realpath(request.workspace).catch(() => resolve(request.workspace)) : null;
  return { tools, workspace };
}

async function run(request: RunRequest, context: Parameters<BackendAdapter['run']>[1]): Promise<string> {
  context.signal.throwIfAborted();
  const { executable, auth } = await preflight(request);
  const model = modelSlug(request, (auth.key === null && account?.catalog) || fallbackCatalog());
  const { tools, workspace } = await toolGrants(request);
  const secrets = auth.key ? [auth.key] : [];
  await mkdir(request.stateDir, { recursive: true });
  const paths = agyHome(await mkdtemp(join(request.stateDir, 'agy-home-')));
  try {
    await prepareAgyHome(paths, { systemPrompt: request.systemPrompt, tools, apiKey: auth.key !== null });
    if (auth.key === null) await shareLoginKeychain(paths);
    context.signal.throwIfAborted();
    context.onSkillRead?.(null);
    const work = await realpath(paths.work);
    return await runAgyPrint(
      {
        command: executable,
        // 作業場所は --add-dir で足す（起動するフォルダにはしない）
        args: agyPrintArgs(model, process.platform, workspace === null ? [] : [workspace]),
        env: agyEnv(paths, auth.key),
        // 作業フォルダでは動かさない（agy は起動したフォルダと親の AGENTS.md などを指示として読むため）
        cwd: paths.work,
        prompt: request.prompt,
        model,
        allowedTools: [...AGY_BUILTIN_TOOLS, ...tools],
        // 相対パスは起動したフォルダ（空）か作業場所から解かれるので、両方を起点として確かめる
        readRoots: workspace === null ? [] : [work, workspace],
        secrets,
      },
      context,
    );
  } catch (error) {
    if (error instanceof BackendError || context.signal.aborted) throw error;
    const detail = redact(errorMessage(error), secrets);
    throw new BackendError(classifyErrorText(detail), t('failed', { detail }));
  } finally {
    // 一時 HOME（会話の記録・キャッシュ）は残さない。キーチェーンへのリンクは先に外す
    await releaseLoginKeychain(paths).catch(() => undefined);
    await rm(paths.home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

export const agyAdapter: BackendAdapter = {
  info: () => ({
    id: ID,
    label: 'Antigravity',
    // Web 検索と作業場所のファイルを読む道具は、役割が許したときだけ専用エージェントに渡す。書く道具・コマンド・skills は渡さない
    capabilities: {
      webSearch: true,
      webFetch: false,
      readFiles: true,
      readAnywhere: false,
      writeFiles: false,
      writeAnywhere: false,
      runCommands: false,
      skills: false,
    },
    options: [],
    permissionRules: [],
    // 作業場所で読んだ中身を、検索の問い合わせに乗せて外へ送れる
    leakRisks: [['readFiles', 'webSearch']],
    unrestricted: [],
    midRunPost: null,
    toolsOption: null,
    local: false,
    frameGeneration: false,
    setup: {
      ...NO_SETUP,
      manualCli: { binary: 'agy', docsUrl: 'https://antigravity.google/docs/cli' },
      apiKey: { envVar: AGY_KEY_ENV, issuer: 'Gemini', url: 'https://aistudio.google.com/apikey' },
      login: canLogin() ? { label: t('loginLabel'), waiting: t('loginWaiting') } : null,
    },
  }),
  probe,
  readQuota,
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
