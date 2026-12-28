import { BackendRegistry } from './backends/registry.ts';
import type { BackendAdapter, BackendDescriptor, RunRequest } from './backends/types.ts';
import { Dispatcher } from './dispatcher.ts';
import { parseLine } from './line-parser.ts';
import type { Permissions, RunnerEvent } from './protocol.ts';

/** レビュアーの権限（作業フォルダ内の読み書きとコマンド・スキル、外も読む。Web と外への書き込みはなし） */
export const EXPERT: Permissions = {
  webSearch: false,
  webFetch: false,
  readFiles: true,
  readAnywhere: true,
  writeFiles: true,
  writeAnywhere: false,
  runCommands: true,
  skills: true,
};
export const ALL: Permissions = { ...EXPERT, webSearch: true, webFetch: true, writeAnywhere: true };

export function setup(descriptors: readonly BackendDescriptor[]) {
  const seen = new Map<string, RunRequest>();
  const adapters = descriptors.map((descriptor): BackendAdapter => ({
    info: () => descriptor,
    probe: () => Promise.resolve({ status: 'ready', statusMessage: '' }),
    run(request) {
      seen.set(descriptor.id, request);
      return Promise.resolve('ok');
    },
  }));
  const events: RunnerEvent[] = [];
  const dispatcher = new Dispatcher({
    registry: new BackendRegistry(adapters),
    runnerVersion: '9.9.9',
    send: (event) => events.push(event),
    exit: () => {},
  });
  const run = (backend: string, permissions: Permissions, extra: Partial<RunRequest> = {}): void =>
    dispatcher.receive(
      parseLine(
        JSON.stringify({
          type: 'run',
          id: `job-${backend}`,
          backend,
          dataRoot: '/',
          workspace: '/ws',
          stateDir: '/state',
          readableDirs: [],
          systemPrompt: '',
          prompt: 'hello',
          intent: '',
          model: '',
          permissions,
          skills: [],
          images: [],
          options: {},
          ...extra,
        }),
      ),
    );
  return { seen, events, run };
}

export const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
