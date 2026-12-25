// 利用枠（残量）と使用量の読み取り値（Snapshot.quotas）。Rust の guild_domain::backend::QuotaReading と同じ形。
// 残りは「残っている割合」を 0〜100 の整数で持つ（使用率ではない）。単位の変換はランナーが済ませている。

/** 枠の時間の長さ。分からない長さは other（label で区別する） */
export type QuotaPeriod = 'five_hour' | 'daily' | 'weekly' | 'monthly' | 'other';

/** ok: 値がある。unknown: まだ知らせがない。local: 上限のないローカル実行。needs_auth: ログインが要る。
 * unsupported: この方式（API キーなど）では取れない。error: 取得に失敗した（detail に理由） */
export type QuotaState = 'ok' | 'unknown' | 'local' | 'needs_auth' | 'unsupported' | 'error';

export interface QuotaWindow {
  period: QuotaPeriod;
  /** 同じ長さの枠を区別する名前（モデル群など。なければ空） */
  label: string;
  /** 残りの割合（0〜100 の整数）。null は不明 */
  remainingPercent: number | null;
  /** 回復する時刻（Unix ミリ秒）。null は不明 */
  resetsAt: number | null;
  /** 使い切って止められている */
  limited: boolean;
}

export interface QuotaTokens {
  /** since_start: アプリの起動から。today: 今日（取得元の集計）。lifetime: 累計 */
  scope: 'since_start' | 'today' | 'lifetime';
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

export interface QuotaReading {
  backend: string;
  /** 同じログインを表すキー（同じなら同じ枠。エージェントの人数分に数えない） */
  account: string;
  state: QuotaState;
  detail: string;
  plan: string | null;
  windows: QuotaWindow[];
  tokens: QuotaTokens | null;
  /** 読み取った時刻（Unix ミリ秒） */
  observedAt: number;
}
