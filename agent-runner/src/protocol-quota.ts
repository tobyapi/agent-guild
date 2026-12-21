// AI ごとの利用枠（残量）と使用量の読み取り値。protocol.ts の一部（同じ内部契約）で、protocol.ts から再輸出する。
// 単位はここで1つにそろえる: 残りは「残っている割合」を 0〜100 の百分率で持つ（使用率ではない）。
// 取得元ごとの単位（Claude SDK は使用割合 0〜1、Codex は使用率 0〜100、agy は残り割合 0〜1）は quota/units.ts で変換する。

/** 枠の時間の長さ。分からない長さは other（label で区別する） */
export type QuotaPeriod = 'five_hour' | 'daily' | 'weekly' | 'monthly' | 'other';

export interface QuotaWindow {
  period: QuotaPeriod;
  /** 同じ長さの枠を区別する名前（モデル群・枠の名前。なければ空） */
  label: string;
  /** 残りの割合（0〜100 の整数の百分率。使用率ではない）。分からなければ null */
  remainingPercent: number | null;
  /** 回復する時刻（Unix ミリ秒）。分からなければ null */
  resetsAt: number | null;
  /** 使い切って止められている（取得元がそう知らせた） */
  limited: boolean;
}

/**
 * 読み取りの状態。ok は枠の値がある。unknown はまだ知らせが来ていない（Claude の最初の応答の前など）。
 * local は上限のないローカル実行。needs_auth はログインが要る。unsupported はこの方式では枠を取れない（API キーなど）。
 * error は取得に失敗した（detail に理由）
 */
export type QuotaState = 'ok' | 'unknown' | 'local' | 'needs_auth' | 'unsupported' | 'error';

/** 使用量の実績（取得元が数えたトークン）。scope は数えた範囲 */
export interface QuotaTokens {
  /** since_start: ランナーの起動から（このアプリの中だけ）。today: 今日（取得元の集計）。lifetime: これまでの累計 */
  scope: 'since_start' | 'today' | 'lifetime';
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

export interface QuotaReading {
  backend: string;
  /** 同じログインを表すキー（バックエンドと認証方式から作る。同じなら同じ枠で、エージェントの人数分に数えない） */
  account: string;
  state: QuotaState;
  /** 状態の補足（取得元の文面。秘密は含めない。なければ空） */
  detail: string;
  /** 契約の名前（分かれば。plus・pro など） */
  plan: string | null;
  windows: QuotaWindow[];
  tokens: QuotaTokens | null;
  /** 読み取った時刻（Unix ミリ秒） */
  observedAt: number;
}
