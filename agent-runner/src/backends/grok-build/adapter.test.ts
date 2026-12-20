// Grok Build のアダプタ: 申告・状態の確認・会話（偽の ACP エージェント。本物の grok は呼ばない）。
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { credentialStore } from '../../credentials/store.ts';
import { FAKE_ACP_AGENT, trackSpawns, useTempRoot } from '../acp/acp.test-support.ts';
import { grokBuildAdapter } from '../grok-build.ts';
import { runContext, runRequest } from '../run.test-support.ts';
import { findGrokBuild, isGrokBuild } from './config.ts';

const closures = vi.hoisted(() => [] as Promise<void>[]);
const fakeArgs = vi.hoisted(() => [] as string[]);
vi.mock('node:child_process', async (importOriginal) =>
  trackSpawns(await importOriginal<typeof import('node:child_process')>(), closures),
);
vi.mock('../../credentials/store.ts', () => ({ credentialStore: vi.fn() }));
vi.mock('./config.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./config.ts')>()),
  GROK_BUILD_ARGS: fakeArgs,
  findGrokBuild: vi.fn(),
  isGrokBuild: vi.fn(),
}));
const root = useTempRoot(closures);

/** 偽のエージェントを mode で動かし、申告する認証方式を決める。受けた要求は requests()、grok の履歴は grokHome() に残る */
async function fake(mode: string, methods: string): Promise<void> {
  fakeArgs.splice(0, fakeArgs.length, await root.script(FAKE_ACP_AGENT), mode);
  vi.stubEnv('FAKE_METHODS', methods);
  vi.stubEnv('FAKE_LOG', join(root.path, 'requests.log'));
  vi.stubEnv('GROK_HOME', grokHome());
}
const grokHome = () => join(root.path, 'grok-home');
const requests = async () => (await readFile(join(root.path, 'requests.log'), 'utf8')).trim().split('\n');

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('XAI_API_KEY', '');
  vi.mocked(findGrokBuild).mockReturnValue(process.execPath);
  vi.mocked(isGrokBuild).mockResolvedValue(true);
  vi.mocked(credentialStore).mockResolvedValue(null);
});
afterEach(() => vi.unstubAllEnvs());

const request = () => ({ ...runRequest('grok-build'), stateDir: root.path, systemPrompt: 'あなたはハルです' });
const context = () => runContext(AbortSignal.timeout(10_000));
const echoed = (text: string) =>
  JSON.parse(text.slice('こんにちは'.length)) as {
    authenticated: unknown;
    sessionMeta: { systemPromptOverride: string };
  };

describe('申告', () => {
  it('会話だけを申告し、API キーをアプリから設定できる', () => {
    const info = grokBuildAdapter.info();
    expect(info).toMatchObject({ id: 'grok-build', label: 'Grok Build' });
    expect(Object.values(info.capabilities).every((usable) => !usable)).toBe(true);
    expect(info.setup.apiKey).toMatchObject({ envVar: 'XAI_API_KEY' });
  });
});

describe('状態の確認', () => {
  it('grok がなければ使えない。別の grok も使わない', async () => {
    vi.mocked(findGrokBuild).mockReturnValue(null);
    expect(await grokBuildAdapter.probe()).toMatchObject({ status: 'unavailable' });
    vi.mocked(findGrokBuild).mockReturnValue(process.execPath);
    vi.mocked(isGrokBuild).mockResolvedValue(false);
    expect(await grokBuildAdapter.probe()).toMatchObject({ status: 'unavailable' });
  });

  it('保存済みのログインがあれば使える。モデルの一覧は grok が申告するものを読み、作ったセッションは消す', async () => {
    await fake('ok', 'cached_token');
    const probe = await grokBuildAdapter.probe();
    expect(probe).toMatchObject({ status: 'ready', defaultModel: 'alpha-high' });
    expect(probe.models?.map(({ id }) => id)).toEqual(['alpha-high', 'alpha-low', 'beta']);
    expect(probe.statusMessage).toContain('grok');
    expect(await requests()).toEqual(['initialize', 'authenticate', 'session/new', '_x.ai/session/delete']);
  });

  it('置き換えたシステムプロンプトに grok が警告を出したら、状態の説明に添える', async () => {
    await fake('warn', 'cached_token');
    const probe = await grokBuildAdapter.probe();
    expect(probe.status).toBe('ready');
    expect(probe.statusMessage).toContain('replaced system prompt does not apply to alpha-high');
  });

  it('アプリに保存したキーがあれば、キーで使える', async () => {
    vi.mocked(credentialStore).mockResolvedValue('saved-key');
    await fake('ok', 'cached_token,xai.api_key');
    expect((await grokBuildAdapter.probe()).statusMessage).toContain('API');
  });

  it('どの認証方式も申告されないか、認証を断られたら、認証が必要とする', async () => {
    await fake('ok', 'other');
    const probe = await grokBuildAdapter.probe();
    expect(probe.status).toBe('needs_auth');
    expect(probe.statusMessage).toContain(grokBuildAdapter.info().setup.login ? 'Grok Build' : 'grok login');
    await fake('badauth', 'cached_token');
    expect((await grokBuildAdapter.probe()).status).toBe('needs_auth');
  });
});

describe('会話', () => {
  it('ログインを優先して認証し、人格を置き換えのシステムプロンプトで渡して本文を返す', async () => {
    await fake('ok', 'xai.api_key,cached_token');
    const run = context();
    const text = await grokBuildAdapter.run(request(), run);
    expect(text.startsWith('こんにちは')).toBe(true);
    expect(echoed(text).authenticated).toEqual({ methodId: 'cached_token', _meta: { headless: true } });
    expect(echoed(text).sessionMeta.systemPromptOverride.startsWith('あなたはハルです')).toBe(true);
    // モデルを選んでいなければ grok の既定のまま（使用量には grok の現在のモデルを添える）
    expect(await requests()).not.toContain('session/set_config_option');
    expect(run.onUsage).toHaveBeenCalledWith({ model: 'other' });
  });

  it('終わったら、作業用の一時フォルダ・grok のセッション・その作業場所の発言の履歴を残さない', async () => {
    await fake('ok', 'cached_token');
    await grokBuildAdapter.run(request(), context());
    expect((await readdir(root.path)).filter((name) => name.startsWith('grok-build-'))).toEqual([]);
    expect((await requests()).at(-1)).toBe('_x.ai/session/delete');
    expect(await readdir(join(grokHome(), 'sessions'))).toEqual([]);
  });

  it('選んだモデルをセッションの設定で固定する。固定できなければモデルが見つからない失敗にする', async () => {
    await fake('ok', 'cached_token');
    const run = context();
    await grokBuildAdapter.run({ ...request(), model: 'beta' }, run);
    expect(run.onUsage).toHaveBeenCalledWith({ model: 'beta' });
    await fake('nomodel', 'cached_token');
    await expect(grokBuildAdapter.run({ ...request(), model: 'gone' }, context())).rejects.toMatchObject({
      code: 'model_not_found',
    });
  });

  it('アプリに保存したキーがあれば、キーで認証する', async () => {
    vi.mocked(credentialStore).mockResolvedValue('saved-key');
    await fake('ok', 'cached_token,xai.api_key');
    const text = await grokBuildAdapter.run(request(), context());
    expect(echoed(text).authenticated).toEqual({ methodId: 'xai.api_key', _meta: { headless: true } });
  });

  it('道具を呼んだら止める。認証できなければ認証の失敗にする', async () => {
    await fake('tool', 'cached_token');
    await expect(grokBuildAdapter.run(request(), context())).rejects.toMatchObject({
      code: 'unsupported_permission',
    });
    await fake('ok', 'other');
    await expect(grokBuildAdapter.run(request(), context())).rejects.toMatchObject({ code: 'auth' });
  });

  it('画像は受け付けない', async () => {
    const withImage = { ...request(), images: [{ path: '/a.png', mediaType: 'image/png' }] };
    await expect(grokBuildAdapter.run(withImage as never, context())).rejects.toMatchObject({ code: 'bad_request' });
  });
});
