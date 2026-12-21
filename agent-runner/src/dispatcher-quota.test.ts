import { afterEach, expect, it } from 'vitest';
import { BackendRegistry } from './backends/registry.ts';
import { NO_SETUP, type BackendAdapter } from './backends/types.ts';
import { forwardLiveQuotas, quotaWork } from './dispatcher-quota.ts';
import type { QuotaReading, RunnerEvent } from './protocol.ts';
import { publishQuota, setQuotaListener } from './quota/hub.ts';
import { readQuotas } from './quota/read.ts';
import { emptyReading } from './quota/units.ts';

afterEach(() => setQuotaListener(null));

function adapter(id: string, readQuota?: BackendAdapter['readQuota']): BackendAdapter {
  const permissions = {
    webSearch: false,
    webFetch: false,
    readFiles: false,
    readAnywhere: false,
    writeFiles: false,
    writeAnywhere: false,
    runCommands: false,
    skills: false,
  };
  return {
    info: () => ({
      id,
      label: id,
      capabilities: permissions,
      options: [],
      permissionRules: [],
      leakRisks: [],
      unrestricted: [],
      midRunPost: null,
      toolsOption: null,
      local: false,
      frameGeneration: false,
      setup: NO_SETUP,
    }),
    probe: () => Promise.resolve({ status: 'ready', statusMessage: '' }),
    run: () => Promise.resolve(''),
    ...(readQuota ? { readQuota } : {}),
  };
}

const ok = (id: string): QuotaReading => emptyReading(id, `${id}:desktop`, 'ok', '', 1);

it('quota 要求は readQuota を持つアダプタだけを読み、1回の quota イベントで送って空の結果で終える', async () => {
  const sent: RunnerEvent[] = [];
  const registry = new BackendRegistry([
    adapter('a', () => Promise.resolve(ok('a'))),
    adapter('b'),
    adapter('c', () => Promise.resolve(null)),
  ]);
  const text = await quotaWork(
    registry,
    (event) => sent.push(event),
    () => true,
  )(new AbortController().signal);
  expect(text).toBe('');
  expect(sent).toEqual([{ type: 'quota', readings: [ok('a')] }]);
});

it('1つが失敗・時間切れでも、ほかの読み取りは返し、失敗は error の状態にする', async () => {
  const readings = await readQuotas(
    [
      adapter('fail', () => Promise.reject(new Error('boom'))),
      adapter('slow', () => new Promise(() => {})),
      adapter('good', () => Promise.resolve(ok('good'))),
    ],
    new AbortController().signal,
    20,
  );
  expect(readings.map((r) => [r.backend, r.state, r.detail])).toEqual([
    ['fail', 'error', 'boom'],
    ['slow', 'error', 'timeout'],
    ['good', 'ok', ''],
  ]);
});

it('実行中の知らせは1件ずつ送り、閉じたあとは送らない', () => {
  const sent: RunnerEvent[] = [];
  let open = true;
  forwardLiveQuotas(
    (event) => sent.push(event),
    () => open,
  );
  publishQuota(ok('claude'));
  open = false;
  publishQuota(ok('claude'));
  expect(sent).toEqual([{ type: 'quota', readings: [ok('claude')] }]);
});
