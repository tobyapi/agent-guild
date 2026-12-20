// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { backendInfo, NO_SETUP } from '@/shared/lib/backends.test-support';
import { settingsApi } from '../api';
import { BackendConnection } from './BackendConnection';

vi.mock('../api', () => ({
  settingsApi: { backendApiKey: vi.fn(), openUrl: vi.fn().mockResolvedValue(null) },
}));

const apiKey = { envVar: 'TEST_API_KEY', issuer: 'Example', url: 'https://example.org/keys' };
const login = { label: 'ブラウザーでログイン', waiting: 'ログイン中' };
const manualCli = { binary: 'tool', docsUrl: 'https://example.org/install', loginCommand: 'tool login' };
const tool = backendInfo({
  label: 'Test CLI',
  status: 'needs_auth',
  setup: { ...NO_SETUP, apiKey, login, manualCli },
});
const keyApi = vi.mocked(settingsApi.backendApiKey);
const unset = '{"source":"unset","supported":true}';

afterEach(() => {
  cleanup();
  keyApi.mockReset();
  vi.clearAllMocks();
});

it('ログイン可能な CLI はキーの設定を開いたときだけ保存状況を調べる', async () => {
  keyApi.mockResolvedValue(unset);
  render(<BackendConnection backend={tool} />);
  expect(screen.getByRole('button', { name: login.label })).toBeTruthy();
  expect(screen.queryByText('tool login')).toBeNull();
  expect(keyApi).not.toHaveBeenCalled();
  const toggle = screen.getByRole('button', { name: 'API キーの設定' });
  fireEvent.click(toggle);
  expect(await screen.findByText('キー未設定')).toBeTruthy();
  expect(keyApi).toHaveBeenCalledExactlyOnceWith('fake', 'status');
  expect(screen.getByText(/CLI のログイン、環境変数 TEST_API_KEY/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'キーの取得先を開く' }));
  expect(settingsApi.openUrl).toHaveBeenCalledWith(apiKey.url);
  const field = screen.getByLabelText('Example の API キー');
  fireEvent.change(field, { target: { value: 'draft-only' } });
  fireEvent.click(toggle);
  expect(screen.queryByLabelText('Example の API キー')).toBeNull();
  fireEvent.click(toggle);
  expect((await screen.findByLabelText<HTMLInputElement>('Example の API キー')).value).toBe('');
  await screen.findByText('キー未設定');
});

it('CLI が見つからない場合は手動の導入ページに案内し、ログインは始めない', () => {
  render(<BackendConnection backend={{ ...tool, status: 'unavailable' }} />);
  expect(screen.queryByRole('button', { name: login.label })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Test CLI の公式手順' }));
  expect(settingsApi.openUrl).toHaveBeenCalledWith(manualCli.docsUrl);
  expect(keyApi).not.toHaveBeenCalled();
});

it('手動ログインのコマンドと、保存機能のない OS での環境変数名を表示する', async () => {
  keyApi.mockResolvedValue('{"source":"unset","supported":false}');
  render(<BackendConnection backend={{ ...tool, setup: { ...tool.setup, login: null } }} />);
  expect(screen.getByText('tool login')).toBeTruthy();
  expect(await screen.findByText(/この OS では環境変数 TEST_API_KEY/)).toBeTruthy();
  expect(screen.queryByLabelText('Example の API キー')).toBeNull();
  expect(screen.queryByRole('button', { name: '保存' })).toBeNull();
});

it('保存先の応答が不正な場合は再試行でき、保存失敗時も入力値や例外の詳細を表示しない', async () => {
  keyApi
    .mockResolvedValueOnce('invalid')
    .mockResolvedValueOnce(unset)
    .mockRejectedValueOnce(new Error('private-value'));
  render(<BackendConnection backend={{ ...tool, setup: { ...NO_SETUP, apiKey } }} />);
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'もう一度試す' }));
  await screen.findByText('キー未設定');
  const field = screen.getByLabelText<HTMLInputElement>('Example の API キー');
  fireEvent.change(field, { target: { value: 'private-value' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  await screen.findByRole('alert');
  expect(field.value).toBe('');
  expect(document.body.textContent).not.toContain('private-value');
  expect(keyApi).toHaveBeenLastCalledWith(tool.id, 'set', 'private-value');
});
