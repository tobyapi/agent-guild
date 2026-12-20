// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useBackends } from '@/features/runtime';
import { backendInfo, NO_SETUP } from '@/shared/lib/backends.test-support';
import { settingsApi } from '../api';
import { useSettingsStore } from '../store';
import { BackendsSection } from './BackendsSection';

vi.mock('@/features/runtime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/runtime')>()),
  useBackends: vi.fn(),
  refreshBackends: vi.fn().mockResolvedValue(undefined),
  applyLatestBackendSnapshot: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../api', () => ({
  settingsApi: {
    openUrl: vi.fn().mockResolvedValue(null),
    installBackendCli: vi.fn(),
    setBackendAuthMode: vi.fn().mockResolvedValue(null),
    backendApiKey: vi.fn().mockResolvedValue('{"source":"unset","supported":true}'),
  },
}));

const codex = backendInfo({
  id: 'codex',
  label: 'Codex',
  status: 'unavailable',
  setup: {
    ...NO_SETUP,
    install: {
      cli: 'Codex CLI',
      publisher: 'OpenAI',
      scriptUrl: 'https://chatgpt.com/codex/install.sh',
      shell: '/bin/sh',
      binary: 'codex',
      env: {},
      docsUrl: 'https://learn.chatgpt.com/docs/codex/cli#install-codex',
      loginCommand: 'codex login',
      windowsCommand: 'npm install -g @openai/codex',
    },
  },
});
const GUIDE = 'Codex CLI のインストール手順';

afterEach(() => {
  cleanup();
  useSettingsStore.setState({ settingUpBackend: null, setupErrors: {} });
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('Codex が使えないとき、公式インストールコマンドを表示・コピーできる', () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  vi.mocked(useBackends).mockReturnValue([codex]);
  render(<BackendsSection />);
  fireEvent.click(screen.getByText('Codex'));
  expect(screen.getByText(GUIDE)).toBeTruthy();
  const command = 'curl -fsSL https://chatgpt.com/codex/install.sh | sh';
  expect(screen.getByText(command)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'コマンドをコピー' }));
  expect(writeText).toHaveBeenCalledWith(command);
  fireEvent.click(screen.getByRole('button', { name: /OpenAI の公式手順/ }));
  expect(settingsApi.openUrl).toHaveBeenCalledWith('https://learn.chatgpt.com/docs/codex/cli#install-codex');
  expect(screen.getByRole('button', { name: '再確認' })).toBeTruthy();
});

it('選択中の認証方法を表示し、API 方式に切り替わってからキーを読む', async () => {
  const backend = {
    ...codex,
    status: 'ready' as const,
    setup: { ...codex.setup, authMode: 'desktop' as const, apiKey: { envVar: 'OPENAI_API_KEY', issuer: 'OpenAI' } },
  };
  vi.mocked(useBackends).mockReturnValue([backend]);
  const view = render(<BackendsSection initialId="codex" />);
  await act(async () => {
    await Promise.resolve();
  });
  const group = screen.getByRole('group', { name: 'Codex の認証方法' });
  expect(screen.getByRole('button', { name: 'アカウント' }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByLabelText('OpenAI の API キー')).toBeNull();
  await act(async () => {
    fireEvent.click(within(group).getByRole('button', { name: 'API キー' }));
    await Promise.resolve();
  });
  expect(settingsApi.setBackendAuthMode).toHaveBeenCalledWith('codex', 'api');
  expect(settingsApi.backendApiKey).not.toHaveBeenCalled();
  vi.mocked(useBackends).mockReturnValue([{ ...backend, setup: { ...backend.setup, authMode: 'api' } }]);
  view.rerender(<BackendsSection initialId="codex" />);
  expect(await screen.findByLabelText('OpenAI の API キー')).toBeTruthy();
});

it('インストール後にログインが必要になったら、インストール手順を閉じる', () => {
  vi.mocked(useBackends).mockReturnValue([codex]);
  const view = render(<BackendsSection initialId="codex" />);
  expect(screen.getByText(GUIDE)).toBeTruthy();
  const login = { label: 'ChatGPT でログイン', waiting: 'ブラウザーで ChatGPT にログインしてください。' };
  vi.mocked(useBackends).mockReturnValue([{ ...codex, status: 'needs_auth', setup: { ...codex.setup, login } }]);
  view.rerender(<BackendsSection />);
  expect(screen.queryByText(GUIDE)).toBeNull();
  expect(screen.getByText('ログインが必要')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'ChatGPT でログイン' })).toBeTruthy();
});

it('Windows では PowerShell 用のコマンドを表示し、Mac のセットアップ操作を隠す', () => {
  vi.stubGlobal('navigator', { userAgent: 'Windows NT 10.0' });
  vi.mocked(useBackends).mockReturnValue([codex]);
  render(<BackendsSection initialId="codex" />);
  expect(screen.getByText('PowerShell で実行するコマンド')).toBeTruthy();
  expect(screen.getByText('npm install -g @openai/codex')).toBeTruthy();
  expect(screen.queryByText(/curl -fsSL/)).toBeNull();
  expect(screen.queryByRole('button', { name: /をセットアップ/ })).toBeNull();
});

it.each([
  ['claude', 'Claude Code'],
  ['codex', 'Codex CLI'],
] as const)('Mac の %s はセットアップ中にボタンを無効にし、失敗したらその場でやり直せる', async (id, label) => {
  vi.stubGlobal('navigator', { userAgent: 'Macintosh' });
  const setup = { ...codex.setup, install: { ...codex.setup.install!, cli: label } };
  vi.mocked(useBackends).mockReturnValue([{ ...codex, id, label, setup }]);
  let rejectInstall!: (reason: Error) => void;
  const pending = new Promise<null>((_resolve, reject) => {
    rejectInstall = reject;
  });
  vi.mocked(settingsApi.installBackendCli).mockReturnValueOnce(pending).mockResolvedValueOnce(null);
  render(<BackendsSection initialId={id} />);
  fireEvent.click(screen.getByRole('button', { name: label + ' をセットアップ' }));
  expect(settingsApi.installBackendCli).toHaveBeenLastCalledWith(id);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'セットアップ中…' }).disabled).toBe(true);
  await act(async () => {
    rejectInstall(new Error('インターネット接続を確認してください。'));
    await Promise.resolve();
  });
  expect(screen.getByRole('alert').textContent).toContain('インターネット接続');
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'もう一度試す' }));
    await Promise.resolve();
  });
  expect(screen.queryByRole('alert')).toBeNull();
});
