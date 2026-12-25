// アダプタの登録表。新しいバックエンドは backends/<id>.ts に BackendAdapter を実装し、BUILTIN_ADAPTERS に1行足す。
// Rust・React の変更は不要（能力・状態・設定項目はアダプタが申告し、ready / backends で届く）。

import { errorMessage, logInfo } from '../log.ts';
import { t } from '../texts/index.ts';
import type { BackendInfo } from '../protocol.ts';
import { claudeAdapter } from './claude.ts';
import { codexAdapter } from './codex.ts';
import { codexTheme } from '../themes/codex.ts';
import { codexBackground, codexBackgroundReady } from '../backgrounds/codex.ts';
import { grokAdapter } from './grok.ts';
import { grokBuildAdapter } from './grok-build.ts';
import { museAdapter } from './muse.ts';
import { ollamaAdapter } from './ollama.ts';
import { deepseekAdapter } from './deepseek.ts';
import { geminiAdapter } from './gemini.ts';
import { agyAdapter } from './agy.ts';
import { EMPTY_CATALOG, type BackendAdapter, type BackendProbe, type ModelCatalog } from './types.ts';

const BUILTIN_ADAPTERS: readonly BackendAdapter[] = [
  claudeAdapter,
  { ...codexAdapter, theme: codexTheme, background: codexBackground, backgroundReady: codexBackgroundReady },
  grokAdapter,
  museAdapter,
  ollamaAdapter,
  deepseekAdapter,
  geminiAdapter,
  agyAdapter,
  grokBuildAdapter,
];

export class BackendRegistry {
  readonly #adapters = new Map<string, BackendAdapter>();

  readonly #latest = new Map<string, Promise<BackendInfo>>();
  #revision = 0;

  constructor(adapters: readonly BackendAdapter[]) {
    for (const adapter of adapters) {
      const { id } = adapter.info();
      if (this.#adapters.has(id)) throw new Error(`バックエンド ID が重複しています: ${id}`);
      this.#adapters.set(id, adapter);
    }
  }

  find(id: string): BackendAdapter | undefined {
    return this.#adapters.get(id);
  }

  /** 登録順のアダプタ（利用枠の読み取りに使う） */
  adapters(): BackendAdapter[] {
    return [...this.#adapters.values()];
  }

  /** 各アダプタの情報に状態（probe の結果）を合わせる。probe に失敗したアダプタは unavailable として申告する */
  async describe(changed?: string): Promise<BackendInfo[]> {
    this.#revision++;
    // キー・認証方式・ログインの変更で、無関係な CLI のセッションを作り直さない。
    for (const [id, adapter] of this.#adapters) {
      if (!changed || changed === id || !this.#latest.has(id)) this.#latest.set(id, describeAdapter(adapter));
    }
    // 並行して新しい検査が始まったら、その結果を待つ。古い状態で一覧を上書きしない。
    for (;;) {
      const revision = this.#revision;
      const results = await Promise.all(this.#latest.values());
      if (revision === this.#revision) return results;
    }
  }
}

async function describeAdapter(adapter: BackendAdapter): Promise<BackendInfo> {
  const [probe, catalog] = await Promise.all([probeOf(adapter), catalogOf(adapter)]);
  const backgroundGeneration = Boolean(adapter.background) && (await adapter.backgroundReady?.()) !== false;
  return {
    ...adapter.info(),
    ...catalog,
    ...probe,
    backgroundGeneration,
    ...(adapter.theme ? { themeGeneration: true } : {}),
  };
}

/** probe に失敗したら unavailable */
async function probeOf(adapter: BackendAdapter): Promise<BackendProbe> {
  try {
    return await adapter.probe();
  } catch (error) {
    return { status: 'unavailable', statusMessage: t('probeFailed', { reason: errorMessage(error) }) };
  }
}

/** モデルの一覧を聞けなければ、分からないとする */
async function catalogOf(adapter: BackendAdapter): Promise<ModelCatalog> {
  try {
    return (await adapter.catalog?.()) ?? EMPTY_CATALOG;
  } catch (error) {
    logInfo(`${adapter.info().id} のモデルの一覧を確認できませんでした（${errorMessage(error)}）`);
    return EMPTY_CATALOG;
  }
}

export const createBuiltinRegistry = (): BackendRegistry => new BackendRegistry(BUILTIN_ADAPTERS);
