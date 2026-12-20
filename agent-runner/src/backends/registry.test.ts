import { afterEach, expect, it, vi } from 'vitest';
import { setBackendAuthMode } from './auth-mode.ts';
import { grokAdapter } from './grok.ts';
import { BackendRegistry, createBuiltinRegistry } from './registry.ts';
import type { BackendAdapter, BackendProbe } from './types.ts';

const ready: BackendProbe = { status: 'ready', statusMessage: 'ready' };

function stubAdapter(id: string) {
  return {
    info: () => ({ ...grokAdapter.info(), id }),
    probe: vi.fn<BackendAdapter['probe']>().mockResolvedValue(ready),
    run: vi.fn<BackendAdapter['run']>(),
  };
}

afterEach(() => {
  setBackendAuthMode('codex', 'desktop');
  setBackendAuthMode('claude', 'desktop');
});

it('個別の接続変更では対象のツールだけ検査し、手動の再確認では全件を更新する', async () => {
  const a = stubAdapter('a');
  const b = stubAdapter('b');
  const registry = new BackendRegistry([a, b]);
  await registry.describe('a');
  a.probe.mockResolvedValueOnce({ status: 'needs_auth', statusMessage: 'missing' });
  const updated = await registry.describe('a');
  expect(updated.map(({ id, status }) => [id, status])).toEqual([
    ['a', 'needs_auth'],
    ['b', 'ready'],
  ]);
  expect(a.probe).toHaveBeenCalledTimes(2);
  expect(b.probe).toHaveBeenCalledTimes(1);
  expect((await registry.describe()).map(({ status }) => status)).toEqual(['ready', 'ready']);
  expect(b.probe).toHaveBeenCalledTimes(2);
});

it('古い検査が遅れて完了しても、変更後の状態を上書きしない', async () => {
  const a = stubAdapter('a');
  let finish!: (probe: BackendProbe) => void;
  a.probe.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const registry = new BackendRegistry([a]);
  const previous = registry.describe();
  const current = await registry.describe('a');
  finish({ status: 'unavailable', statusMessage: 'old' });
  expect(current[0]).toMatchObject(ready);
  await expect(previous).resolves.toEqual(current);
  expect(a.probe).toHaveBeenCalledTimes(2);
});

it.each(['claude', 'codex'])('%s の認証切り替えはログイン操作とキー入力を分離する', (id) => {
  const registry = createBuiltinRegistry();
  const setup = () => registry.find(id)?.info().setup;
  expect(setup()?.authMode).toBe('desktop');
  expect(setup()?.install?.windowsCommand).toBeTruthy();
  setBackendAuthMode(id, 'api');
  expect(setup()).toMatchObject({ authMode: 'api', login: null });
  expect(setup()?.apiKey?.url).toMatch(/^https:\/\//);
  expect(setup()?.apiKey?.envVar).toBeTruthy();
  expect(registry.find('muse')?.info().setup).toMatchObject({
    login: null,
    apiKey: { envVar: 'MODEL_API_KEY' },
    install: { binary: 'codex' },
  });
  expect(registry.find('muse')?.info().setup.authMode).toBeUndefined();
});

it('手動導入する CLI は公式手順とキーの取得先を案内できる', () => {
  const registry = createBuiltinRegistry();
  for (const id of ['agy', 'grok-build']) {
    const setup = registry.find(id)?.info().setup;
    expect(setup?.manualCli?.docsUrl).toMatch(/^https:\/\//);
    expect(setup?.apiKey?.url).toMatch(/^https:\/\//);
    expect(setup?.authMode).toBeUndefined();
  }
});

it('直接 API で使う Grok は CLI の導入手順を表示しない', () => {
  const api = createBuiltinRegistry().find('grok')?.info().setup;
  expect(api?.apiKey?.url).toMatch(/^https:\/\//);
  expect(api?.manualCli?.docsUrl).toBeUndefined();
  expect(api?.install).toBeNull();
});
