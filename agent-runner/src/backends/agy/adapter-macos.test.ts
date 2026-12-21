// Antigravity（agy）のアダプタの macOS: 保存済みの Google ログイン（キーチェーン）を、一時 HOME に置くリンクで使う
// （本物の agy もキーチェーンの中身も使わない）。
import { lstat, mkdtemp, readlink, rm, stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { credentialStore } from '../../credentials/store.ts';
import { agyAdapter } from '../agy.ts';
import { pretendPlatform, runContext, runRequest } from '../run.test-support.ts';
import { findAgy } from './config.ts';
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
  ],
};
const SIGNED_IN = { signedIn: true, tier: 'Google AI Pro', catalog: CATALOG };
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

describe('macOS（保存済みの Google ログインを、キーチェーンへのリンクで使う）', () => {
  pretendPlatform('darwin');

  it('ログインの窓は申告しないが、保存済みのログインを確かめて使う', async () => {
    expect(agyAdapter.info().setup.login).toBeNull();
    const probe = await agyAdapter.probe();
    expect(probeAccount).toHaveBeenCalled();
    expect(probe).toMatchObject({ status: 'ready', defaultModel: 'gemini-4-neon', models: CATALOG.models });
  });

  it('ログインしていなければ、アプリでログインするかキーを設定するよう案内する', async () => {
    vi.mocked(probeAccount).mockResolvedValue(SIGNED_OUT);
    const probe = await agyAdapter.probe();
    expect(probe).toMatchObject({ status: 'needs_auth' });
    expect(probe.statusMessage).toContain('Antigravity');
    await expect(agyAdapter.run(request(), runContext())).rejects.toMatchObject({ code: 'auth' });
  });

  it('ログインで動かすときはキーを渡さず、一時 HOME にキーチェーンへのリンクだけを置き、終わったら消す', async () => {
    vi.stubEnv('USER', 'haru');
    await agyAdapter.probe();
    let link: { target: string; isLink: boolean } | null = null;
    const seen: { spec?: AgyPrint } = {};
    vi.mocked(runAgyPrint).mockImplementationOnce(async (spec) => {
      seen.spec = spec;
      const path = join(spec.env.HOME ?? '', 'Library', 'Keychains');
      link = { target: await readlink(path), isLink: (await lstat(path)).isSymbolicLink() };
      return '返事';
    });
    expect(await agyAdapter.run(request(), runContext())).toBe('返事');
    const spec = seen.spec!;
    const home = spec.env.HOME ?? '';
    expect(home.startsWith(join(state, 'agy-home-'))).toBe(true);
    expect(spec.env).not.toHaveProperty('GEMINI_API_KEY');
    expect(spec.env).toMatchObject({ USER: 'haru', LOGNAME: 'haru' });
    expect(link).toEqual({ target: join(homedir(), 'Library', 'Keychains'), isLink: true });
    await expect(stat(home)).rejects.toThrow();
  });

  it('キーで動かすときは、キーチェーンへのリンクも利用者の名前も渡さない', async () => {
    vi.mocked(credentialStore).mockResolvedValue('saved-key');
    vi.stubEnv('USER', 'haru');
    const seen: { spec?: AgyPrint; linked?: boolean } = {};
    vi.mocked(runAgyPrint).mockImplementationOnce(async (spec) => {
      seen.spec = spec;
      seen.linked = await lstat(join(spec.env.HOME ?? '', 'Library', 'Keychains')).then(
        () => true,
        () => false,
      );
      return '返事';
    });
    await agyAdapter.run(request(), runContext());
    expect(seen.linked).toBe(false);
    expect(seen.spec?.env.GEMINI_API_KEY).toBe('saved-key');
    expect(seen.spec?.env).not.toHaveProperty('USER');
  });
});
