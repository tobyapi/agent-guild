// 利用枠の読み取り値（Snapshot.quotas）のスキーマ。
import type { QuotaPeriod, QuotaReading, QuotaState, QuotaTokens, QuotaWindow } from '../domain';
import { arrayOf, boolean, nullable, number, objectOf, oneOf, string } from '../schema';
import type { Schema } from '../schema';

const quotaWindowSchema = {
  period: oneOf<QuotaPeriod>({ five_hour: true, daily: true, weekly: true, monthly: true, other: true }),
  label: string,
  remainingPercent: nullable(number),
  resetsAt: nullable(number),
  limited: boolean,
} satisfies Schema<QuotaWindow>;

const quotaTokensSchema = {
  scope: oneOf<QuotaTokens['scope']>({ since_start: true, today: true, lifetime: true }),
  inputTokens: nullable(number),
  outputTokens: nullable(number),
  totalTokens: nullable(number),
} satisfies Schema<QuotaTokens>;

export const quotaReadingSchema = {
  backend: string,
  account: string,
  state: oneOf<QuotaState>({ ok: true, unknown: true, local: true, needs_auth: true, unsupported: true, error: true }),
  detail: string,
  plan: nullable(string),
  windows: arrayOf(objectOf(quotaWindowSchema)),
  tokens: nullable(objectOf(quotaTokensSchema)),
  observedAt: number,
} satisfies Schema<QuotaReading>;
