// 4層ペルソナ（Rust の guild-domain agent/persona.rs）と、人格の確認・表情の差分・表現の豊かさ。

/** 思考コンパス。各軸は -2〜2（0 は指定なし） */
export interface MindAxes {
  /** 負: 慎重・検証重視 ／ 正: 大胆・試行重視 */
  boldness: number;
  /** 負: 結論ファースト ／ 正: 共感・背景重視 */
  empathy: number;
  /** 負: 収束・批評型 ／ 正: 発散・アイデア型 */
  divergence: number;
}

/** 呼称（空は指定なし。各40文字まで） */
export interface AddressSlots {
  /** 一人称 */
  firstPerson: string;
  /** 人間の呼び方 */
  user: string;
  /** 仲間（ほかのエージェント）の呼び方 */
  peers: string;
  /** 口癖・語尾 */
  catchphrase: string;
}

/** 文体の濃さ */
export type VoiceIntensity = 'faint' | 'standard' | 'rich';

/** 場面モジュレーション。smart: 挨拶・雑談・完了の報告では豊かに、実務・エラーでは明快に。always: いつでも */
export type Modulation = 'smart' | 'always';

/** 固有の音色モチーフ（音色の名前と、基準音からの半音数2つ。0〜24） */
export interface Motif {
  timbre: string;
  notes: [number, number];
}

export interface Persona {
  /** 第1層: 個別の仕事ルール（4000文字まで） */
  instructions: string;
  /** 第2層: 思考コンパス */
  axes: MindAxes;
  /** 第3層: 呼称 */
  address: AddressSlots;
  /** 第3層: 文体の濃さ */
  intensity: VoiceIntensity;
  /** 第4層: 場面モジュレーション */
  modulation: Modulation;
  /** 固有の音色（null は ID から自動で決める） */
  motif: Motif | null;
}

/** システムプロンプトの占有量（UTF-16 単位）。persona は人格と文体の分、limit は上限の目安（超えても保存はできる） */
export interface PromptGauge {
  used: number;
  persona: number;
  limit: number;
}

/** 台本プレビューと実声テストの場面: 初対面の挨拶・調査完了の報告・率直なダメ出し・失敗時のリカバリー */
export type AuditionScene = 'greeting' | 'report' | 'critique' | 'recovery';

/** 表情の差分のスロット（通常の表情はアバターそのもの） */
export type ExpressionSlot = 'thinking' | 'joy' | 'focus' | 'confused' | 'eureka';

/** スロット → 画像の data URL（画像のないスロットは入らない） */
export type AgentExpressions = Partial<Record<ExpressionSlot, string>>;

/** 全体設定「表現の豊かさ」: 静寂・標準・豊か */
export type Expressiveness = 'quiet' | 'standard' | 'rich';
