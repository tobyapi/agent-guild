// Grok Build の状態の確認: ACP で初期化して認証方式を聞き、使える方式があれば認証してセッションを1つ作り、
// 選べるモデル（session/new の models）を読む。発言はしないので、モデルは呼ばない（利用枠を使わない）。
// セッションは会話と同じくシステムプロンプトを置き換えて作り、grok がそれに出す警告（既定のモデルでは効かないなど）を拾う。
// 作ったセッションはすぐ消す（grok の履歴に残さない）。作業場所は空の一時フォルダ。

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AcpConnection, forgetSession, initializeAcp, isObject, type Json } from '../acp/connection.ts';
import { BackendError, type ModelCatalog } from '../types.ts';
import type { ModelSpec } from '../../protocol.ts';
import { GROK_BUILD_ARGS, GROK_BUILD_FORGET, GROK_BUILD_KEY_ENV, grokBuildSystemPrompt } from './config.ts';

const PROBE_TIMEOUT_MS = 30_000;
const LABEL = 'Grok Build';
/** grok が標準エラーに出す、利用者向けの警告の書き出し */
const WARNING_PREFIX = 'warning: ';

export interface GrokBuildAccount {
  /** 使える認証方式（候補のうち、grok が申告した先頭のもの）。なければ null */
  method: string | null;
  /** 選べるモデル（セッションを作れなかった・一覧がなければ null） */
  catalog: ModelCatalog | null;
  /** grok の警告（「置き換えたシステムプロンプトが既定のモデルでは効かない」など。なければ null） */
  warning: string | null;
}

/** session/new の models（ACP の availableModels と currentModelId）から、選べるモデルと既定のモデル */
export function catalogOf(session: Json): ModelCatalog | null {
  const models = isObject(session.models) ? session.models : {};
  const available = Array.isArray(models.availableModels) ? models.availableModels : [];
  const specs = available.flatMap((entry): ModelSpec[] => {
    if (!isObject(entry) || typeof entry.modelId !== 'string' || !entry.modelId) return [];
    const label = typeof entry.name === 'string' && entry.name ? entry.name : entry.modelId;
    const description = typeof entry.description === 'string' ? entry.description : '';
    return [{ id: entry.modelId, label, description, efforts: [], defaultEffort: null }];
  });
  if (specs.length === 0) return null;
  const current = typeof models.currentModelId === 'string' ? models.currentModelId : '';
  return { models: specs, defaultModel: specs.some(({ id }) => id === current) ? current : specs[0]!.id };
}

/** 標準エラーの「warning: …」の最初の1行（なければ null） */
export function cliWarning(stderr: string): string | null {
  const line = stderr.split(/\r?\n/).find((text) => text.startsWith(WARNING_PREFIX));
  return line?.slice(WARNING_PREFIX.length).trim().slice(0, 400) || null;
}

async function readAccount(connection: AcpConnection, methods: readonly string[], cwd: string) {
  const offered = await initializeAcp(connection, LABEL);
  const method = methods.find((candidate) => offered.includes(candidate)) ?? null;
  if (method === null) return { method, catalog: null };
  await connection.request('authenticate', { methodId: method, _meta: { headless: true } });
  const session = await connection.request('session/new', {
    cwd,
    mcpServers: [],
    _meta: { systemPromptOverride: grokBuildSystemPrompt('') },
  });
  if (typeof session.sessionId === 'string') await forgetSession(connection, GROK_BUILD_FORGET, session.sessionId);
  return { method, catalog: catalogOf(session) };
}

/**
 * 認証方式を確かめ、使えればモデルの一覧と grok の警告も読む。候補（methods）は先のものを優先する。
 * 認証を断られたら BackendError（auth）で投げる
 */
export async function probeAccount(
  executable: string,
  env: Record<string, string>,
  methods: readonly string[],
): Promise<GrokBuildAccount> {
  const cwd = await mkdtemp(join(tmpdir(), 'guild-grok-build-probe-'));
  // 渡すキーは出力から伏せる（警告の文面も状態の説明に出すため）
  const secrets = env[GROK_BUILD_KEY_ENV] ? [env[GROK_BUILD_KEY_ENV]] : [];
  const connection = new AcpConnection(
    { command: executable, args: [...GROK_BUILD_ARGS], env, cwd },
    { label: LABEL, secrets, onNotification: () => undefined },
  );
  const timer = setTimeout(() => connection.fail(new BackendError('timeout', `${LABEL}: no answer`)), PROBE_TIMEOUT_MS);
  try {
    const account = await readAccount(connection, methods, cwd);
    // 警告は標準エラーに出る。子プロセスが終わってから読む（出し終えたあと）
    connection.close();
    await connection.exited;
    return { ...account, warning: account.method === null ? null : cliWarning(connection.stderr) };
  } finally {
    clearTimeout(timer);
    connection.close();
    // 子プロセスが終わってから消す（Windows では終わるまで作業フォルダを使っている）
    await connection.exited;
    await rm(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
