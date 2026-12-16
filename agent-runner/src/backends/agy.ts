// agy（Google Antigravity CLI）経由の Gemini。ACP（agy acp）で話す。既存の gemini.ts（Developer API を直接呼ぶ）とは別。
// 初版は会話だけ: agy 自身の道具・コマンド・ファイル操作は使わせない（agy/acp.ts が権限の問い合わせを断り、道具の呼び出しで止める）。
// agy の囲い（macOS の Seatbelt など）の効き方は scripts/agy-sandbox-boundary-probe.py で確かめてから広げる。
// 認証は Gemini API キーだけ（OAuth とキーチェーンは使わない）。利用者の ~/.gemini は使わず、実行ごとに一時 HOME を作る。

import { rm } from 'node:fs/promises';
import { apiKeyEnvironment } from '../credentials/store.ts';
import { errorMessage } from '../log.ts';
import { runAcpTurn } from './agy/acp.ts';
import {
  AGY_AUTH_METHOD,
  AGY_KEY_ENV,
  AGY_PATH_ENV,
  agyArgs,
  agyEnv,
  agyHome,
  findAgy,
  prepareAgyHome,
} from './agy/config.ts';
import {
  BackendError,
  NO_SETUP,
  classifyErrorText,
  type BackendAdapter,
  type BackendProbe,
  type ModelCatalog,
} from './types.ts';

const ID = 'agy';
const LABEL = 'Gemini (Antigravity CLI)';
/** 境界の確認（.github/workflows/agy-sandbox-boundary-check.yml）で使っているモデル */
const DEFAULT_MODEL = 'gemini-4-neon';

const catalog = (): ModelCatalog => ({
  defaultModel: DEFAULT_MODEL,
  models: [
    {
      id: DEFAULT_MODEL,
      label: 'Gemini 4 Neon',
      description: '会話だけ（この版ではファイル・Web・コマンドの道具を使えません）',
      efforts: [],
      defaultEffort: null,
    },
  ],
});

async function apiKey(): Promise<string | null> {
  const key = (await apiKeyEnvironment(ID, AGY_KEY_ENV))[AGY_KEY_ENV]?.trim();
  return key ? key : null;
}

async function probe(): Promise<BackendProbe> {
  if (process.platform === 'win32')
    return { status: 'unavailable', statusMessage: 'この版の agy 対応は macOS と Linux だけです。' };
  if (findAgy() === null)
    return {
      status: 'unavailable',
      statusMessage: `agy（Antigravity CLI）が見つかりません。インストールするか、${AGY_PATH_ENV} で場所を指定してください。`,
    };
  return (await apiKey())
    ? { status: 'ready', statusMessage: '会話だけ使えます（道具はまだ使えません）' }
    : { status: 'needs_auth', statusMessage: `${AGY_KEY_ENV}（Gemini API キー）を設定してください。` };
}

export const agyAdapter: BackendAdapter = {
  info: () => ({
    id: ID,
    label: LABEL,
    // 初版は道具を渡さない（会話だけ）。agy の囲いを確かめたら広げる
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
    setup: { ...NO_SETUP, apiKey: { envVar: AGY_KEY_ENV } },
  }),
  probe,
  catalog: () => Promise.resolve(catalog()),
  async run(request, context) {
    context.signal.throwIfAborted();
    if (process.platform === 'win32')
      throw new BackendError('unsupported_permission', 'agy: macOS と Linux だけ対応しています');
    const executable = findAgy();
    if (executable === null) throw new BackendError('internal', `agy が見つかりません（${AGY_PATH_ENV}）`);
    const model = request.model || DEFAULT_MODEL;
    if (request.images.length) throw new BackendError('bad_request', 'agy: この版では画像を渡せません');
    const key = await apiKey();
    if (!key) throw new BackendError('auth', `agy: ${AGY_KEY_ENV}（Gemini API キー）を設定してください`);
    const paths = agyHome(request.stateDir);
    try {
      await prepareAgyHome(paths, model, request.systemPrompt);
      context.signal.throwIfAborted();
      context.onSkillRead?.(null);
      return await runAcpTurn(
        { command: executable, args: agyArgs(paths), env: agyEnv(paths, key), cwd: request.workspace },
        { workspace: request.workspace, authMethod: AGY_AUTH_METHOD, model, prompt: request.prompt, secret: key },
        context,
      );
    } catch (error) {
      if (error instanceof BackendError || context.signal.aborted) throw error;
      const detail = errorMessage(error).split(key).join('[REDACTED]');
      throw new BackendError(classifyErrorText(detail), `agy: ${detail}`);
    } finally {
      // 一時 HOME（会話の記録・キャッシュ）は残さない
      await rm(paths.home, { recursive: true, force: true });
    }
  },
};
