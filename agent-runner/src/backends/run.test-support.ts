// アダプタの run のテストで使う、依頼（RunRequest）と実行の文脈（RunContext）の組み立て。
import { afterAll, beforeAll, vi } from 'vitest';
import type { RunContext, RunRequest } from './types.ts';

export const REAL_MACOS = process.platform === 'darwin';

export function pretendMacOS(): void {
  pretendPlatform('darwin');
}

/** そのファイル（または describe）のテストの間、OS を platform と申告する */
export function pretendPlatform(platform: NodeJS.Platform): void {
  const original = process.platform;
  beforeAll(() => {
    Object.defineProperty(process, 'platform', { value: platform });
  });
  afterAll(() => {
    Object.defineProperty(process, 'platform', { value: original });
  });
}

/** バックエンド backend への依頼。権限は読み書きとコマンドだけ（Web と作業場所の外への書き込みはなし） */
export const runRequest = (backend: string): RunRequest => ({
  type: 'run',
  id: 'j',
  backend,
  dataRoot: '/',
  workspace: '/work',
  stateDir: '/state',
  readableDirs: [],
  model: '',
  prompt: 'hello',
  systemPrompt: 'system',
  intent: '',
  options: {},
  skills: [],
  images: [],
  permissions: {
    webSearch: false,
    webFetch: false,
    readFiles: backend !== 'ollama' || process.platform !== 'darwin',
    readAnywhere: false,
    writeFiles: backend !== 'ollama' || process.platform !== 'darwin',
    writeAnywhere: false,
    runCommands: backend !== 'ollama',
    skills: true,
  },
});

export const runContext = (signal = new AbortController().signal): RunContext => ({
  signal,
  onActivity: vi.fn(),
  onPost: vi.fn(),
  onUsage: vi.fn(),
});
