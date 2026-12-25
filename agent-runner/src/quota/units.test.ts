import { describe, expect, it } from 'vitest';
import {
  millisFromIso,
  millisFromUnixSeconds,
  periodFromMinutes,
  redact,
  remainingFromRemainingFraction,
  remainingFromRemainingPercent,
  remainingFromUsedFraction,
  remainingFromUsedPercent,
} from './units.ts';

describe('残りの百分率への変換（向きと尺度）', () => {
  it('使用率25%に相当する入力は、どの取得元でも残り75になる', () => {
    expect(remainingFromUsedFraction(0.25)).toBe(75); // Claude SDK の utilization（使用割合 0〜1）
    expect(remainingFromUsedPercent(25)).toBe(75); // Codex の usedPercent・statusLine（使用率 0〜100）
    expect(remainingFromRemainingFraction(0.75)).toBe(75); // agy の remaining_fraction（残り割合 0〜1）
    expect(remainingFromRemainingPercent(75)).toBe(75); // Codex の individualLimit（残り% 0〜100）
  });

  it('使用率と残率を取り違えると値が変わることを固定する', () => {
    expect(remainingFromUsedPercent(18)).toBe(82);
    expect(remainingFromRemainingPercent(18)).toBe(18);
    expect(remainingFromUsedFraction(0.18)).toBe(82);
    expect(remainingFromRemainingFraction(0.18)).toBe(18);
  });

  it('0〜1 の値を 0〜100 として読まない（逆も）', () => {
    expect(remainingFromUsedFraction(1)).toBe(0);
    expect(remainingFromUsedPercent(1)).toBe(99);
    expect(remainingFromRemainingFraction(1)).toBe(100);
    expect(remainingFromRemainingPercent(1)).toBe(1);
  });

  it('範囲外は 0〜100 に収め、数でない値は不明（null）にする', () => {
    expect(remainingFromUsedPercent(130)).toBe(0);
    expect(remainingFromUsedFraction(-0.5)).toBe(100);
    expect(remainingFromUsedPercent(undefined)).toBeNull();
    expect(remainingFromRemainingFraction('0.5')).toBeNull();
    expect(remainingFromUsedFraction(Number.NaN)).toBeNull();
  });
});

describe('時刻と枠の長さ', () => {
  it('Unix 秒はミリ秒に、0 以下は不明にする', () => {
    expect(millisFromUnixSeconds(1_798_772_400)).toBe(1_798_772_400_000);
    expect(millisFromUnixSeconds(0)).toBeNull();
  });

  it('ISO 8601 を読み、1970年（回復の予定なし）は不明にする', () => {
    expect(millisFromIso('2026-12-25T01:00:00Z')).toBe(Date.UTC(2026, 11, 25, 1));
    expect(millisFromIso('1970-01-01T00:00:00Z')).toBeNull();
    expect(millisFromIso('not a date')).toBeNull();
  });

  it('5時間・1日・1週間・月だけを名前にする', () => {
    expect(periodFromMinutes(300)).toBe('five_hour');
    expect(periodFromMinutes(1440)).toBe('daily');
    expect(periodFromMinutes(10_080)).toBe('weekly');
    expect(periodFromMinutes(43_200)).toBe('monthly');
    expect(periodFromMinutes(60)).toBe('other');
    expect(periodFromMinutes(null)).toBe('other');
  });
});

it('秘密を伏せる（空の秘密では何もしない）', () => {
  expect(redact('bad key AIza-secret here', ['AIza-secret'])).toBe('bad key [REDACTED] here');
  expect(redact('no secret', [''])).toBe('no secret');
});
