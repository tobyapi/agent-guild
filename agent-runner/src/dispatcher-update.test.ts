// CLI の更新（updateCli）と、同じ CLI を使う実行の排他。
import { expect, it, vi } from 'vitest';
import { PLAIN } from './backends/descriptor.test-support.ts';
import { BackendRegistry } from './backends/registry.ts';
import { BackendError, type BackendAdapter } from './backends/types.ts';
import { Dispatcher } from './dispatcher.ts';
import { parseLine } from './line-parser.ts';
import type { CliUpdateResult, RunnerEvent } from './protocol.ts';

const PERMISSIONS = {
  webSearch: false,
  webFetch: false,
  readFiles: false,
  readAnywhere: false,
  writeFiles: false,
  writeAnywhere: false,
  runCommands: false,
  skills: false,
};
const UPDATED: CliUpdateResult = { status: 'updated', before: '1.0.0', after: '1.0.1' };

function gate<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, ng) => {
    resolve = ok;
    reject = ng;
  });
  return { promise, resolve, reject };
}

function setup() {
  const update = gate<CliUpdateResult>();
  const run = gate<string>();
  const updateCli = vi.fn(() => update.promise);
  const adapter = (id: string, updatable: boolean): BackendAdapter => ({
    info: () => ({
      id,
      label: id,
      capabilities: PERMISSIONS,
      options: [],
      permissionRules: [],
      leakRisks: [],
      unrestricted: [],
      midRunPost: null,
      ...PLAIN,
      setup: { ...PLAIN.setup, ...(updatable && { update: { cli: 'Tool', signal: 'tool-update' } }) },
    }),
    probe: () => Promise.resolve({ status: 'ready', statusMessage: '' }),
    run: ({ prompt }) => (prompt === 'hold' ? run.promise : Promise.resolve(`echo: ${prompt}`)),
    ...(updatable && { updateCli }),
  });
  const events: RunnerEvent[] = [];
  const dispatcher = new Dispatcher({
    registry: new BackendRegistry([adapter('tool', true), adapter('other', false)]),
    runnerVersion: '0',
    send: (event) => events.push(event),
    exit: vi.fn(),
  });
  const receive = (request: object) => dispatcher.receive(parseLine(JSON.stringify(request)));
  const start = (id: string, prompt: string, backend = 'tool') =>
    receive({
      type: 'run',
      id,
      backend,
      dataRoot: '/',
      workspace: `/${id}`,
      stateDir: '/state',
      readableDirs: [],
      systemPrompt: '',
      prompt,
      intent: '',
      model: '',
      permissions: PERMISSIONS,
      skills: [],
      images: [],
      options: {},
    });
  const askUpdate = (id: string, backend = 'tool') => receive({ type: 'updateCli', id, backend });
  const end = (id: string) =>
    vi.waitFor(() => {
      const event = events.find((item) => (item.type === 'result' || item.type === 'error') && item.id === id);
      if (!event) throw new Error(`${id} は終わっていない`);
      return event;
    });
  const ended = (id: string) =>
    events.some((item) => (item.type === 'result' || item.type === 'error') && item.id === id);
  return { update, run, updateCli, events, dispatcher, start, askUpdate, end, ended };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const text = (result: CliUpdateResult) => JSON.stringify(result);

it('更新したら、モデルの一覧（backends）を送り直してから結果を返す', async () => {
  const guild = setup();
  guild.askUpdate('u');
  guild.update.resolve(UPDATED);
  expect(await guild.end('u')).toEqual({ type: 'result', id: 'u', text: text(UPDATED) });
  expect(guild.events.map((event) => event.type)).toEqual(['backends', 'result']);
});

it('同じ CLI の実行中は始めず、終わったら始められる。ほかのバックエンドの実行は関係しない', async () => {
  const guild = setup();
  guild.start('r', 'hold');
  guild.askUpdate('u1');
  expect(await guild.end('u1')).toMatchObject({ text: text({ status: 'busy' }) });
  expect(guild.updateCli).not.toHaveBeenCalled();
  guild.run.resolve('done');
  await guild.end('r');
  guild.askUpdate('u2');
  expect(guild.updateCli).toHaveBeenCalledOnce();

  const other = setup();
  other.start('r', 'hold', 'other');
  other.askUpdate('u');
  expect(other.updateCli).toHaveBeenCalledOnce();
});

it('更新中に届いた実行は待ち、更新が終わったら始まる。ほかのバックエンドは待たない', async () => {
  const guild = setup();
  guild.askUpdate('u');
  guild.start('r', 'hi');
  guild.start('o', 'hi', 'other');
  await guild.end('o');
  await settle();
  expect(guild.ended('r')).toBe(false);
  expect(guild.events).toContainEqual({ type: 'activity', id: 'r', detail: 'CLI の更新が終わるのを待っています' });
  guild.update.resolve(UPDATED);
  expect(await guild.end('r')).toMatchObject({ type: 'result', text: 'echo: hi' });
});

it('更新が失敗しても、待っていた実行は始まる', async () => {
  const guild = setup();
  guild.askUpdate('u');
  guild.start('r', 'hi');
  guild.update.reject(new BackendError('timeout', '時間切れ'));
  expect(await guild.end('u')).toMatchObject({ type: 'error', code: 'timeout', message: '時間切れ' });
  expect(await guild.end('r')).toMatchObject({ type: 'result' });
});

it('待っている実行は中断できる', async () => {
  const guild = setup();
  guild.askUpdate('u');
  guild.start('r', 'hi');
  guild.dispatcher.cancel('r');
  expect(await guild.end('r')).toMatchObject({ type: 'error', code: 'cancelled' });
});

it('更新中の2回目は始めない', async () => {
  const guild = setup();
  guild.askUpdate('u1');
  guild.askUpdate('u2');
  expect(await guild.end('u2')).toMatchObject({ text: text({ status: 'busy' }) });
  expect(guild.updateCli).toHaveBeenCalledOnce();
});

it('更新を申告していないバックエンドは断る', async () => {
  const guild = setup();
  guild.askUpdate('u', 'other');
  expect(await guild.end('u')).toMatchObject({ type: 'error', code: 'bad_request' });
});
