// 4種類の取得元の応答を QuotaReading にする部分（通信しない）。
import { afterEach, describe, expect, it } from 'vitest';
import { claudeQuota, claudeWindow, observeClaudeRateLimit, resetClaudeQuota } from '../backends/claude/quota.ts';
import { codexReading, mergeCodexUpdate } from '../backends/codex-runtime/rate-limits.ts';
import { agyEnvelopes, agyErrorText, parseAgyUsage } from '../backends/agy/usage.ts';
import { addOllamaTokens, ollamaQuota, resetOllamaQuota } from '../backends/ollama/quota.ts';
import type { QuotaReading } from '../protocol-quota.ts';
import { setQuotaListener } from './hub.ts';

const NOW = Date.UTC(2026, 11, 21, 3);

afterEach(() => {
  setQuotaListener(null);
  resetClaudeQuota();
  resetOllamaQuota();
});

describe('Codex（account/rateLimits/read）', () => {
  const limits = {
    rateLimits: {
      planType: 'plus',
      primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1_798_772_400 },
      secondary: { usedPercent: 82, windowDurationMins: 10_080, resetsAt: 1_799_031_600 },
    },
  };

  it('usedPercent（使用率）を残り%に、resetsAt（秒）をミリ秒にする', () => {
    const reading = codexReading('codex:desktop', limits, null, NOW);
    expect(reading.state).toBe('ok');
    expect(reading.plan).toBe('plus');
    expect(reading.windows).toEqual([
      { period: 'five_hour', label: '', remainingPercent: 75, resetsAt: 1_798_772_400_000, limited: false },
      { period: 'weekly', label: '', remainingPercent: 18, resetsAt: 1_799_031_600_000, limited: false },
    ]);
  });

  it('rateLimitsByLimitId を優先し、codex 以外の枠は名前で区別する', () => {
    const byId = {
      ...limits,
      rateLimitsByLimitId: {
        codex: limits.rateLimits,
        spark: { limitName: 'Spark', primary: { usedPercent: 10, windowDurationMins: 300 } },
      },
    };
    const labels = codexReading('codex:desktop', byId, null, NOW).windows.map((w) => w.label);
    expect(labels).toEqual(['', '', 'Spark']);
  });

  it('今日の日別トークンを実績にする（ない日は0）', () => {
    const usage = { summary: {}, dailyUsageBuckets: [{ startDate: '2026-12-21', tokens: 120_000 }] };
    expect(codexReading('codex:desktop', limits, usage, NOW).tokens?.totalTokens).toBe(120_000);
    expect(codexReading('codex:desktop', limits, { summary: {}, dailyUsageBuckets: [] }, NOW).tokens?.totalTokens).toBe(
      0,
    );
    expect(codexReading('codex:desktop', limits, null, NOW).tokens).toBeNull();
  });

  it('枠のない応答は unknown', () => {
    expect(codexReading('codex:desktop', { rateLimits: {} }, null, NOW).state).toBe('unknown');
  });

  it('更新通知は届いた枠だけを置き換える', () => {
    const before = codexReading('codex:desktop', limits, null, NOW);
    const update = { rateLimits: { limitId: 'codex', primary: { usedPercent: 50, windowDurationMins: 300 } } };
    const after = mergeCodexUpdate(before, update, NOW + 1);
    expect(after.windows.map((w) => [w.period, w.remainingPercent])).toEqual([
      ['weekly', 18],
      ['five_hour', 50],
    ]);
  });
});

describe('Claude（rate_limit_event だけ）', () => {
  it('知らせが来る前は unknown（値を作らない）', () => {
    expect(claudeQuota(NOW)).toMatchObject({ state: 'unknown', windows: [] });
  });

  it('utilization（使用割合 0〜1）を残り%に、resetsAt（秒）をミリ秒にする', () => {
    expect(
      claudeWindow({ status: 'allowed', rateLimitType: 'seven_day', utilization: 0.25, resetsAt: 1_799_031_600 }),
    ).toEqual({
      key: 'seven_day',
      window: { period: 'weekly', label: '', remainingPercent: 75, resetsAt: 1_799_031_600_000, limited: false },
    });
  });

  it('率のない知らせは、止められていれば残り0、そうでなければ不明', () => {
    expect(claudeWindow({ status: 'rejected', rateLimitType: 'five_hour' })?.window).toMatchObject({
      remainingPercent: 0,
      limited: true,
    });
    expect(claudeWindow({ status: 'allowed', rateLimitType: 'five_hour' })?.window.remainingPercent).toBeNull();
    expect(claudeWindow({ status: 'odd', rateLimitType: 'five_hour' })).toBeNull();
  });

  it('受け取った知らせを記録して送る（同じ種類は上書き）', () => {
    const sent: QuotaReading[] = [];
    setQuotaListener((reading) => sent.push(reading));
    observeClaudeRateLimit({ status: 'allowed', rateLimitType: 'five_hour', utilization: 0.9 }, NOW);
    observeClaudeRateLimit({ status: 'allowed', rateLimitType: 'five_hour', utilization: 0.95 }, NOW + 1);
    expect(sent).toHaveLength(2);
    expect(claudeQuota(NOW + 2)).toMatchObject({ state: 'ok', account: 'claude:desktop' });
    expect(claudeQuota(NOW + 2).windows.map((w) => w.remainingPercent)).toEqual([5]);
  });
});

describe('agy（agy usage --json）', () => {
  const envelope = (fraction: number, extra: object[] = []) => ({
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: {
        groups: [
          {
            name: 'Gemini models',
            buckets: [
              {
                id: 'gemini-weekly',
                name: 'Weekly',
                window: 'weekly',
                remaining_fraction: fraction,
                reset_time: '2026-12-25T01:00:00Z',
              },
              ...extra,
            ],
          },
        ],
      },
    },
  });

  it('remaining_fraction（残り割合 0〜1）を残り%にする', () => {
    const reading = parseAgyUsage(envelope(0.18), 'agy:desktop', NOW);
    expect(reading?.windows).toEqual([
      {
        period: 'weekly',
        label: 'Gemini models',
        remainingPercent: 18,
        resetsAt: Date.UTC(2026, 11, 25, 1),
        limited: false,
      },
    ]);
  });

  it('disabled の枠は数えず、同じグループに複数あれば枠の名前を添える', () => {
    const extra = [
      { id: 'g-5h', name: '5h', window: '5h', remaining_fraction: 0.5 },
      { id: 'off', name: 'Off', window: 'weekly', remaining_fraction: 1, disabled: true },
    ];
    const labels = parseAgyUsage(envelope(0.9, extra), 'agy:desktop', NOW)?.windows.map((w) => w.label);
    expect(labels).toEqual(['Gemini models · Weekly', 'Gemini models · 5h']);
  });

  it('失敗や別のコマンドの応答は読まず、ログの混じった出力から JSON の行を拾う', () => {
    expect(parseAgyUsage({ status: 'ERROR', error: 'not signed in' }, 'agy:desktop', NOW)).toBeNull();
    expect(parseAgyUsage({ status: 'SUCCESS', command: { name: 'chat' } }, 'agy:desktop', NOW)).toBeNull();
    const envelopes = agyEnvelopes('starting…\n{"status":"ERROR","error":"not signed in"}\n');
    expect(agyErrorText(envelopes)).toBe('not signed in');
  });
});

describe('Ollama（トークン数だけ）', () => {
  it('上限はなく local。prompt_eval_count・eval_count を起動から足す', () => {
    expect(ollamaQuota(NOW)).toMatchObject({ state: 'local', windows: [], tokens: { totalTokens: 0 } });
    addOllamaTokens(1200, 300, NOW);
    addOllamaTokens(800, undefined, NOW + 1);
    addOllamaTokens(undefined, undefined, NOW + 2);
    expect(ollamaQuota().tokens).toEqual({
      scope: 'since_start',
      inputTokens: 2000,
      outputTokens: 300,
      totalTokens: 2300,
    });
  });
});
