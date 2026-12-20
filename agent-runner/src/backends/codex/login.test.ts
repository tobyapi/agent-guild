import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ExecFileOptions } from 'node:child_process';

type Exec = (file: string, args: string[], options: ExecFileOptions, complete: (error: Error | null) => void) => void;
const execFile = vi.hoisted(() => vi.fn<Exec>());
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  execFile,
}));
vi.mock('../codex-runtime/executable.ts', () => ({
  findCodex: () => ({ path: 'C:/Program Files/Codex/codex.exe', pathDirs: [] }),
  codexNotFound: () => 'missing',
}));

beforeEach(() => {
  vi.resetModules();
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
  execFile.mockImplementation((_file, _args, _opts, complete) => complete(null));
});

afterEach(() => {
  execFile.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it('Windows は検出した実行ファイルを直接起動し、API キーを認証用プロセスに渡さない', async () => {
  vi.stubEnv('OPENAI_API_KEY', 'test-key');
  vi.stubEnv('OTHER_ACCESS_TOKEN', 'test-token');
  const { loginCodex, CAN_LOGIN } = await import('./login.ts');
  expect(CAN_LOGIN).toBe(true);
  const signal = new AbortController().signal;
  await loginCodex({ signal });
  const call = execFile.mock.calls[0];
  expect(call?.[0]).toBe('C:/Program Files/Codex/codex.exe');
  expect(call?.[1]).toEqual(['login']);
  const options = call?.[2];
  expect(options?.windowsHide).toBe(true);
  expect(options?.signal).toBe(signal);
  expect(options?.timeout).toBe(300_000);
  expect(options?.env).toBeDefined();
  expect(options?.env?.OPENAI_API_KEY).toBeUndefined();
  expect(options?.env?.OTHER_ACCESS_TOKEN).toBeUndefined();
});

it('ファイル式の認証確認は login status を実行し、新しいログインを開始しない', async () => {
  const { hasCodexLogin } = await import('./login.ts');
  expect(await hasCodexLogin({ path: 'codex.exe', pathDirs: [] }, true)).toBe(true);
  expect(execFile.mock.calls[0]?.[1]).toEqual(['-c', 'cli_auth_credentials_store="file"', 'login', 'status']);
});

it('ログイン失敗時に CLI の出力や認証 URL を公開しない', async () => {
  const { loginCodex } = await import('./login.ts');
  execFile.mockImplementationOnce((_file, _args, _opts, complete) =>
    complete(new Error('https://example.org/login?token=private-value')),
  );
  const task = loginCodex({ signal: new AbortController().signal });
  await expect(task).rejects.toMatchObject({ code: 'auth' });
  await expect(task).rejects.not.toThrow(/https:|private-value/);
});
