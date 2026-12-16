import { vi } from 'vitest';
import type { Permissions } from '../../protocol.ts';
import type { RunRequest } from '../types.ts';
import type { ClaudeRun } from './options.ts';

export const WORKER: Permissions = {
  webSearch: true,
  webFetch: true,
  readFiles: true,
  readAnywhere: false,
  writeFiles: true,
  writeAnywhere: false,
  runCommands: false,
  skills: true,
};

export const request = (permissions: Permissions, options: Record<string, unknown> = {}, model = ''): RunRequest => ({
  type: 'run',
  id: 'j1',
  backend: 'claude',
  dataRoot: '/data',
  workspace: '/data/a1/work',
  stateDir: '/data/a1/state/claude',
  readableDirs: ['/data/a0/work'],
  systemPrompt: 'あなたはハルです',
  prompt: 'こんにちは',
  intent: '',
  model,
  permissions,
  skills: [],
  images: [],
  options,
});

export const run = (pluginDir: string | null = null): ClaudeRun => ({
  abortController: new AbortController(),
  pluginDir,
  onPost: vi.fn(),
  onUsage: vi.fn(),
  executable: 'C:\\Users\\me\\.local\\bin\\claude.exe',
});
