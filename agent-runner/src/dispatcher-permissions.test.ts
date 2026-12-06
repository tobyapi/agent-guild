// run の権限は役割で決まり、どのバックエンドにも同じものが届く。Dispatcher は、その中でバックエンドが守って使える操作だけを
// アダプタに渡す（アダプタは申告した以上の操作を受け取らない）。
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { codexAdapter } from './backends/codex.ts';
import { museAdapter } from './backends/muse.ts';
import { BackendRegistry } from './backends/registry.ts';
import { PLAIN } from './backends/descriptor.test-support.ts';
import type { BackendAdapter, BackendDescriptor, RunRequest } from './backends/types.ts';
import { Dispatcher } from './dispatcher.ts';
import { parseLine } from './line-parser.ts';
import type { Permissions, RunnerEvent } from './protocol.ts';

/** 専門家の権限（作業フォルダ内の読み書きとコマンド・スキル、外も読む。Web と外への書き込みはなし） */
const EXPERT: Permissions = {
  webSearch: false,
  webFetch: false,
  readFiles: true,
  readAnywhere: true,
  writeFiles: true,
  writeAnywhere: false,
  runCommands: true,
  skills: true,
};
const ALL: Permissions = { ...EXPERT, webSearch: true, webFetch: true, writeAnywhere: true };

/** コマンドを隔離できない（外への書き込みと Web も許す役割でだけ使える）バックエンドと、道具が少ないバックエンド */
const DESCRIPTORS: readonly BackendDescriptor[] = [
  {
    id: 'unsandboxed',
    label: 'Unsandboxed',
    capabilities: ALL,
    options: [],
    permissionRules: [{ when: 'runCommands', requires: ['writeAnywhere', 'webFetch'] }],
    leakRisks: [],
    unrestricted: [],
    midRunPost: null,
    ...PLAIN,
  },
  {
    id: 'sandboxed',
    label: 'Sandboxed',
    capabilities: { ...ALL, readAnywhere: false, skills: false },
    options: [],
    permissionRules: [],
    leakRisks: [],
    unrestricted: [],
    midRunPost: null,
    ...PLAIN,
  },
];

function setup(descriptors = DESCRIPTORS) {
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

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('Dispatcher は役割の権限を、バックエンドが守れる操作に絞ってから渡す', () => {
  it('同じ権限を渡しても、アダプタが受け取るのは自分が守れる操作だけ（拒否はしない）', async () => {
    const { seen, events, run } = setup();
    run('unsandboxed', EXPERT);
    run('sandboxed', EXPERT);
    await settle();
    expect(seen.get('unsandboxed')?.permissions).toEqual({ ...EXPERT, runCommands: false });
    expect(seen.get('sandboxed')?.permissions).toEqual({ ...EXPERT, readAnywhere: false, skills: false });
    expect(events.filter((event) => event.type === 'error')).toEqual([]);
    expect(events.filter((event) => event.type === 'result')).toHaveLength(2);
  });

  it('渡されていない操作は、バックエンドが持っていても足さない', async () => {
    const readOnly: Permissions = { ...EXPERT, writeFiles: false, runCommands: false, skills: false };
    for (const granted of [readOnly, ALL]) {
      const { seen, run } = setup();
      run('unsandboxed', granted);
      await settle();
      expect(seen.get('unsandboxed')?.permissions).toEqual(granted);
    }
  });
});

describe('バックエンドの制約がスイッチに反する場合', () => {
  const limited: BackendDescriptor = {
    ...DESCRIPTORS[0]!,
    unrestricted: ['runCommands'],
    requiredPermissions: ['skills'],
    permissionRules: [{ when: 'writeAnywhere', requires: ['webFetch'] }],
  };

  it.each([codexAdapter, museAdapter])('明示オフは作業フォルダの準備より先に拒否する %#', async (adapter) => {
    const descriptor = adapter.info();
    const dataRoot = await realpath(await mkdtemp(join(tmpdir(), 'guild-permission-denial-')));
    const owner = join(dataRoot, 'agents', 'a1');
    const workspace = join(owner, 'work');
    const stateDir = join(owner, 'state', descriptor.id);
    const keep = join(stateDir, 'keep');
    try {
      await mkdir(stateDir, { recursive: true });
      await writeFile(keep, 'original');
      const keys = ['readFiles', 'readAnywhere', 'writeFiles', 'runCommands', 'skills'] as const;
      for (const key of keys) {
        const { seen, events, run } = setup([descriptor]);
        run(
          descriptor.id,
          { ...ALL, [key]: false },
          {
            explicitPermissions: [key],
            dataRoot,
            workspace,
            stateDir,
            prepareWorkspace: true,
          },
        );
        await settle();
        expect(seen.size).toBe(0);
        const error = events.find((event) => event.type === 'error');
        expect(error?.code).toBe('unsupported_permission');
        expect(error?.message).toContain(key);
      }
      await expect(realpath(workspace)).rejects.toMatchObject({ code: 'ENOENT' });
      await expect(readFile(keep, 'utf8')).resolves.toBe('original');
    } finally {
      await rm(dataRoot, { recursive: true, force: true });
    }
  });

  it('旧設定のオフを互換実行し、別のスイッチを変更してもオフを要求したことにはしない', async () => {
    const descriptor = codexAdapter.info();
    const selected = { ...EXPERT, webSearch: true, readAnywhere: false };
    const settings: Partial<RunRequest>[] = [{ legacyPermissions: true }, { explicitPermissions: ['webSearch'] }];
    for (const extra of settings) {
      const { seen, run } = setup([descriptor]);
      run(descriptor.id, selected, extra);
      await settle();
      expect(seen.get(descriptor.id)?.permissions).toEqual(selected);
    }
  });

  it('旧設定でもバックエンドに必要な権限がオフなら拒否する', async () => {
    const { seen, events, run } = setup([limited]);
    run(limited.id, { ...ALL, skills: false }, { legacyPermissions: true });
    await settle();
    expect(seen.size).toBe(0);
    expect(events).toContainEqual(expect.objectContaining({ code: 'unsupported_permission' }));
  });

  it.each([codexAdapter, museAdapter])('明示オフで依存する外への書き込みを実行時だけ外す %#', async (adapter) => {
    const descriptor = adapter.info();
    const { seen, run } = setup([descriptor]);
    const granted = { ...ALL, webSearch: false, webFetch: false };
    run(descriptor.id, granted, { explicitPermissions: ['webFetch', 'writeAnywhere'] });
    await settle();
    expect(seen.get(descriptor.id)?.permissions).toEqual({ ...granted, writeAnywhere: false });
  });

  it.each([codexAdapter, museAdapter])('旧設定の Web 閲覧オフを引き継いで実行する %#', async (adapter) => {
    const descriptor = adapter.info();
    const { seen, events, run } = setup([descriptor]);
    run(descriptor.id, EXPERT, { legacyPermissions: true });
    await settle();
    expect(seen.get(descriptor.id)?.permissions).toEqual(EXPERT);
    expect(events).toContainEqual(expect.objectContaining({ type: 'result' }));
  });
});
