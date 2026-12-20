// Antigravity（agy）のアダプタ: 申告・認証の手段の選び方・実行のたびの一時 HOME（本物の agy は呼ばない）。
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { credentialStore } from '../../credentials/store.ts';
import { agyAdapter, modelSlug } from '../agy.ts';
import { pretendPlatform, runContext, runRequest } from '../run.test-support.ts';
import { AGY_AGENT, findAgy } from './config.ts';
import { runAgyPrint, type AgyPrint } from './print.ts';
import { probeAccount } from './probe.ts';

vi.mock('../../credentials/store.ts', () => ({ credentialStore: vi.fn() }));
vi.mock('./print.ts', () => ({ runAgyPrint: vi.fn() }));
vi.mock('./probe.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./probe.ts')>()),
  probeAccount: vi.fn(),
}));
vi.mock('./config.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./config.ts')>()),
  findAgy: vi.fn(),
}));

const CATALOG = {
  defaultModel: 'gemini-4-neon',
  models: [
    { id: 'gemini-4-neon', label: 'Gemini 4 Neon', description: '', efforts: ['low', 'high'], defaultEffort: 'high' },
    { id: 'orchestrator', label: 'Orchestrator', description: '', efforts: [], defaultEffort: null },
  ],
};
const SIGNED_IN = { signedIn: true, tier: 'Google AI Ultra', catalog: CATALOG };
const SIGNED_OUT = { signedIn: false, tier: null, catalog: null };

let state: string;
beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubEnv('GEMINI_API_KEY', '');
  vi.mocked(findAgy).mockReturnValue('/bin/agy');
  vi.mocked(credentialStore).mockResolvedValue(null);
  vi.mocked(probeAccount).mockResolvedValue(SIGNED_IN);
  state = await mkdtemp(join(tmpdir(), 'guild-agy-state-'));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(state, { recursive: true, force: true });
});

const request = () => ({ ...runRequest('agy'), stateDir: state, systemPrompt: 'あなたはハルです' });
/** 実行中（runAgyPrint が呼ばれた時点）の一時 HOME の中身を読む */
function captureHome(): { spec?: AgyPrint; agent?: string; settings?: string | null } {
  const seen: { spec?: AgyPrint; agent?: string; settings?: string | null } = {};
  vi.mocked(runAgyPrint).mockImplementation(async (spec) => {
    seen.spec = spec;
    const home = spec.env.HOME ?? '';
    seen.agent = await readFile(join(home, '.gemini', 'config', 'agents', `${AGY_AGENT}.md`), 'utf8');
    seen.settings = await readFile(join(home, '.gemini', 'antigravity-cli', 'settings.json'), 'utf8').catch(() => null);
    return '返事';
  });
  return seen;
}

describe('Windows（保存済みの Google ログインを使える）', () => {
  pretendPlatform('win32');

  it('会話・Web 検索・作業場所の読み取りだけを申告し、ログインと API キーをアプリから設定できる', () => {
    const info = agyAdapter.info();
    expect(info.label).toBe('Antigravity');
    expect(info.capabilities).toEqual({
      webSearch: true,
      webFetch: false,
      readFiles: true,
      readAnywhere: false,
      writeFiles: false,
      writeAnywhere: false,
      runCommands: false,
      skills: false,
    });
    expect(info.leakRisks).toEqual([['readFiles', 'webSearch']]);
    expect(info.setup.apiKey).toMatchObject({ envVar: 'GEMINI_API_KEY' });
    expect(info.setup.login).not.toBeNull();
  });

  it('ログイン済みなら、契約の名前と agy のモデルの一覧を返す', async () => {
    const probe = await agyAdapter.probe();
    expect(probe).toMatchObject({ status: 'ready', defaultModel: 'gemini-4-neon', models: CATALOG.models });
    expect(probe.statusMessage).toContain('Google AI Ultra');
  });

  it('アプリに保存したキーがあれば、ログインを確かめずにキーで動かす', async () => {
    vi.mocked(credentialStore).mockResolvedValue('saved-key');
    expect(await agyAdapter.probe()).toMatchObject({ status: 'ready' });
    expect(probeAccount).not.toHaveBeenCalled();
    const seen = captureHome();
    await agyAdapter.run(request(), runContext());
    expect(seen.spec?.env.GEMINI_API_KEY).toBe('saved-key');
    expect(seen.spec?.secrets).toEqual(['saved-key']);
    expect(JSON.parse(seen.settings ?? '{}')).toMatchObject({
      modelProvider: 'gemini',
      agentMode: 'default',
      allowNonWorkspaceAccess: false,
    });
  });

  it('ログインも環境変数のキーもなければ、認証が必要とする。キーがあればそれで動かす', async () => {
    vi.mocked(probeAccount).mockResolvedValue(SIGNED_OUT);
    expect(await agyAdapter.probe()).toMatchObject({ status: 'needs_auth' });
    await expect(agyAdapter.run(request(), runContext())).rejects.toMatchObject({ code: 'auth' });
    vi.stubEnv('GEMINI_API_KEY', 'ambient-key');
    expect(await agyAdapter.probe()).toMatchObject({ status: 'ready' });
    const seen = captureHome();
    await agyAdapter.run(request(), runContext());
    expect(seen.spec?.env.GEMINI_API_KEY).toBe('ambient-key');
  });

  it('ログインで動かすときはキーを渡さず、一時 HOME に専用エージェントを書いて、終わったら消す', async () => {
    await agyAdapter.probe();
    const seen = captureHome();
    const granted = { ...request(), options: { effort: 'low' } };
    granted.permissions.webSearch = true;
    expect(await agyAdapter.run(granted, runContext())).toBe('返事');
    const spec = seen.spec!;
    const home = spec.env.USERPROFILE ?? '';
    expect(spec.env).not.toHaveProperty('GEMINI_API_KEY');
    expect(home.startsWith(join(state, 'agy-home-'))).toBe(true);
    expect(spec.cwd.startsWith(home)).toBe(true);
    expect(spec.args).toContain('gemini-4-neon-low');
    expect(spec.allowedTools).toEqual(['manage_task', 'search_web', 'read_file']);
    expect(seen.agent).toContain('あなたはハルです');
    expect(seen.agent).toContain('  - search_web');
    // 権限の設定はログインでも書く（modelProvider だけは API キーのとき）
    expect(JSON.parse(seen.settings ?? '{}')).toMatchObject({ agentMode: 'default', allowNonWorkspaceAccess: false });
    expect(JSON.parse(seen.settings ?? '{}')).not.toHaveProperty('modelProvider');
    await expect(stat(home)).rejects.toThrow();
  });

  it('読み取りを許したら read_file を渡し、作業場所は --add-dir で足す（起動するフォルダは空のまま）', async () => {
    const seen = captureHome();
    await agyAdapter.run(request(), runContext());
    const spec = seen.spec!;
    const workspace = resolve('/work');
    expect(seen.agent).toContain('  - read_file');
    expect(spec.allowedTools).toEqual(['manage_task', 'read_file']);
    expect(spec.args.slice(0, 2)).toEqual(['--add-dir', workspace]);
    expect(spec.readRoots).toContain(workspace);
    expect(spec.readRoots).toHaveLength(2);
    expect(spec.cwd).not.toBe(workspace);
  });

  it('Web 検索も読み取りも許していなければ道具を渡さない。画像は受け付けない', async () => {
    const seen = captureHome();
    const bare = request();
    bare.permissions.readFiles = false;
    await agyAdapter.run(bare, runContext());
    expect(seen.agent).toContain('tools: []');
    expect(seen.spec?.allowedTools).toEqual(['manage_task']);
    expect(seen.spec?.args).not.toContain('--add-dir');
    expect(seen.spec?.readRoots).toEqual([]);
    const withImage = { ...request(), images: [{ path: '/a.png', mediaType: 'image/png' }] };
    await expect(agyAdapter.run(withImage as never, runContext())).rejects.toMatchObject({ code: 'bad_request' });
  });

  it('agy がなければ使えない', async () => {
    vi.mocked(findAgy).mockReturnValue(null);
    expect(await agyAdapter.probe()).toMatchObject({ status: 'unavailable' });
  });
});

describe('macOS・Linux（API キーだけ）', () => {
  pretendPlatform('linux');

  it('ログインは申告せず、キーがなければ認証が必要とする（ログインは確かめない）', async () => {
    expect(agyAdapter.info().setup.login).toBeNull();
    expect(await agyAdapter.probe()).toMatchObject({ status: 'needs_auth' });
    expect(probeAccount).not.toHaveBeenCalled();
    vi.stubEnv('GEMINI_API_KEY', 'ambient-key');
    expect(await agyAdapter.probe()).toMatchObject({ status: 'ready', defaultModel: 'gemini-4-neon' });
  });
});

describe('agy に渡すモデル名', () => {
  it('深さを選べるモデルは「本体-深さ」にし、選んでいなければ既定の深さにする', () => {
    expect(modelSlug({ model: 'gemini-4-neon', options: { effort: 'low' } }, CATALOG)).toBe('gemini-4-neon-low');
    expect(modelSlug({ model: '', options: {} }, CATALOG)).toBe('gemini-4-neon-high');
    expect(modelSlug({ model: 'gemini-4-neon', options: { effort: 'max' } }, CATALOG)).toBe('gemini-4-neon-high');
    expect(modelSlug({ model: 'orchestrator', options: { effort: 'low' } }, CATALOG)).toBe('orchestrator');
    expect(modelSlug({ model: 'free-input', options: {} }, CATALOG)).toBe('free-input');
  });
});
