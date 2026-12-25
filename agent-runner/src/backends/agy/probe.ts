// agy に保存済みの Google ログインがあるかと、選べるモデルを聞く。ACP（agy acp）で初期化してセッションを1つ作るだけで、
// モデルは呼ばない（利用枠を使わない）。ログインしていなければ agy は「Authentication required」（-32000）で断る。
// 一時 HOME で起動する（Windows のログインは資格情報マネージャーにあり、一時 HOME でも読める。macOS はキーチェーンへのリンクを置く）。

import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AcpConnection, initializeAcp, isObject, type Json } from '../acp/connection.ts';
import { BackendError, type ModelCatalog } from '../types.ts';
import type { ModelSpec } from '../../protocol.ts';
import { agyAcpArgs, agyEnv, agyHome } from './config.ts';
import { releaseLoginKeychain, shareLoginKeychain } from './keychain.ts';

/** 推論の深さ（浅い順）。agy のモデル名の末尾に付く */
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const PROBE_TIMEOUT_MS = 20_000;

export interface AgyAccount {
  signedIn: boolean;
  /** 契約の名前（「Google AI Ultra」など。分からなければ null） */
  tier: string | null;
  /** 選べるモデル（聞けなければ null） */
  catalog: ModelCatalog | null;
}

/** 「gemini-4-neon-high」→ 本体「gemini-4-neon」と深さ「high」（深さが付かない名前は深さなし） */
export function splitModel(id: string): { base: string; effort: string | null } {
  const effort = EFFORTS.find((level) => id.endsWith(`-${level}`));
  return effort ? { base: id.slice(0, -effort.length - 1), effort } : { base: id, effort: null };
}

/** agy のモデルの一覧（深さごとに1件）を、モデルと選べる深さの一覧にまとめる */
/** 一覧の1件（「本体-深さ」と表示名）を、本体ごとのモデルに足す */
function addModel(models: Map<string, ModelSpec>, entry: unknown): void {
  if (!isObject(entry) || typeof entry.modelId !== 'string') return;
  const { base, effort } = splitModel(entry.modelId);
  const name = typeof entry.name === 'string' ? entry.name.replace(/\s*\([^)]*\)$/, '') : base;
  const spec = models.get(base) ?? { id: base, label: name, description: '', efforts: [], defaultEffort: null };
  if (effort && !spec.efforts.includes(effort)) spec.efforts.push(effort);
  models.set(base, spec);
}

export function catalogOf(available: readonly unknown[], current: unknown): ModelCatalog | null {
  const models = new Map<string, ModelSpec>();
  for (const entry of available) addModel(models, entry);
  if (models.size === 0) return null;
  for (const spec of models.values()) {
    spec.efforts.sort((a, b) => EFFORTS.indexOf(a) - EFFORTS.indexOf(b));
    spec.defaultEffort = spec.efforts.includes('high') ? 'high' : (spec.efforts.at(-1) ?? null);
  }
  const preferred = typeof current === 'string' ? splitModel(current).base : '';
  const specs = [...models.values()];
  return { models: specs, defaultModel: models.has(preferred) ? preferred : specs[0]!.id };
}

function accountOf(session: Json): AgyAccount {
  const models = isObject(session.models) ? session.models : {};
  const available = Array.isArray(models.availableModels) ? models.availableModels : [];
  const meta = isObject(session._meta) && isObject(session._meta.antigravity) ? session._meta.antigravity : {};
  const tier = isObject(meta.tier) && typeof meta.tier.name === 'string' ? meta.tier.name : null;
  return { signedIn: true, tier, catalog: catalogOf(available, models.currentModelId) };
}

function withTimeout<T>(work: Promise<T>, onTimeout: () => void): Promise<T> {
  const timer = setTimeout(onTimeout, PROBE_TIMEOUT_MS);
  return work.finally(() => clearTimeout(timer));
}

/** 保存済みのログインで agy がセッションを作れるかを確かめる。ログインしていなければ signedIn: false */
export async function probeAccount(executable: string, args: string[] = agyAcpArgs()): Promise<AgyAccount> {
  const paths = agyHome(await mkdtemp(join(tmpdir(), 'guild-agy-probe-')));
  await mkdir(paths.tmp, { recursive: true });
  await shareLoginKeychain(paths);
  const connection = new AcpConnection(
    { command: executable, args, env: agyEnv(paths, null), cwd: paths.tmp },
    { label: 'agy', secrets: [], onNotification: () => undefined },
  );
  try {
    const session = await withTimeout(
      initializeAcp(connection, 'agy').then(() =>
        connection.request('session/new', { cwd: paths.tmp, mcpServers: [] }),
      ),
      () => connection.fail(new BackendError('timeout', 'agy: no answer')),
    );
    return accountOf(session);
  } catch (error) {
    if (error instanceof BackendError && error.code === 'auth') return { signedIn: false, tier: null, catalog: null };
    throw error;
  } finally {
    connection.close();
    await connection.exited;
    await releaseLoginKeychain(paths).catch(() => undefined);
    await rm(paths.home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
