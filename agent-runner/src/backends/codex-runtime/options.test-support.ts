import type { Permissions } from '../../protocol.ts';
import type { RunRequest } from '../types.ts';

export const WORKER: Permissions = {
  webSearch: true,
  webFetch: true,
  readFiles: true,
  readAnywhere: false,
  writeFiles: true,
  writeAnywhere: false,
  runCommands: true,
  skills: true,
};

export const request = (permissions: Permissions, options: Record<string, unknown> = {}, model = ''): RunRequest => ({
  type: 'run',
  id: 'j1',
  backend: 'codex',
  dataRoot: '/',
  workspace: '/data/a1/work',
  stateDir: '/data/a1/state/codex',
  readableDirs: ['/data/a0/work'],
  systemPrompt: 'あなたはソラだ',
  prompt: '実装して',
  intent: '',
  model,
  permissions,
  skills: [],
  images: [],
  options,
});
