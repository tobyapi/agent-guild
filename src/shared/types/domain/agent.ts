import type { BackendId } from './backend';
import type { PermissionKey, Permissions } from './permissions';
import type { Persona } from './persona';
import type { VoiceSettings } from './voice';

/**
 * メンションのない人間の発言への反応。上の段に1人でも（ready な）該当者がいれば、下の段の人は答えない。
 * - lead: 最初に受ける（マネージャーや受付。lead がいるチャンネルでは、メンションのない依頼は lead だけが受ける）
 * - answer: 答える（lead がいなければ、answer の全員が順に答える）
 * - fallback: lead も answer もいないときだけ答える
 * - ignore: 答えない（メンションされたとき・割り振られたときだけ話す）
 */
export type UnmentionedPolicy = 'lead' | 'answer' | 'fallback' | 'ignore';

/** 自発活動で何をするか。activity: 最近の会話を見て必要なら動く。consolidate: 記憶の棚卸し（古い断片をまとめ直す） */
export type AutonomyMode = 'activity' | 'consolidate';

export interface Agent {
  id: string;
  /** 1〜32文字。空白と @ は不可。正規化（NFKC・大文字小文字無視）して他のエージェントや人間と重複不可 */
  name: string;
  /** 絵文字、または data:image/... の画像 */
  avatar: string;
  color: string;
  /** アイコンの枠の ID。空は枠なし。`builtin:<名前>`（内蔵）か `custom:<ID>`（生成。Snapshot.frames） */
  frame: string;
  /** 先頭は役割とサイドバーの区分。残りは分類用（全体で0〜8個、各1〜16文字） */
  tags: string[];
  role: string;
  personality: string;
  tone: string;
  voice: VoiceSettings;
  /** 得意分野。相談相手の一覧やプロンプトに出る（空でもよい） */
  expertise: string;
  backend: BackendId;
  /** 空文字ならバックエンドの既定モデル */
  model: string;
  /** バックエンド固有の設定。キーと型は BackendInfo.options が定める */
  backendOptions: Record<string, unknown>;
  /** このエージェントに保存した許可。実行時の利用可否はバックエンドによる */
  permissions: Permissions;
  explicitPermissions?: PermissionKey[];
  legacyPermissions?: boolean;
  unmentioned: UnmentionedPolicy;
  /** 他のエージェントにメンションされたら、チャンネル外からでも参加して答える（相談相手になる） */
  consultable: boolean;
  /** tasks ブロックでタスクを割り振れる（マネージャー。design.md §7.1） */
  canDelegate: boolean;
  autonomyEnabled: boolean;
  /** 5 以上 */
  autonomyIntervalMin: number;
  autonomyChannelId: string | null;
  autonomyMode: AutonomyMode;
  /** 4層ペルソナのうち、仕事ルール・思考コンパス・呼称・濃さ・場面の使い分け・音色 */
  persona: Persona;
  lastAutonomousAt: number | null;
  createdAt: number;
  /** 論理削除。null 以外は削除済み（一覧には出さず、過去の発言の表示にだけ使う） */
  deletedAt: number | null;
}

export type AgentInput = Omit<
  Agent,
  'id' | 'createdAt' | 'lastAutonomousAt' | 'deletedAt' | 'permissions' | 'legacyPermissions'
> & {
  permissions?: Permissions;
};

/**
 * テンプレートの見た目のアクセント。トークン `--kind-<accent>` と `--kind-<accent>-soft` の名前に対応する（例: 'worker' → --kind-worker）。
 * React は値で分岐せず、CSS 変数を組み立てるだけ（トークンがなければ中立の色に落ちる）。null は中立。
 */
export type TemplateAccent = string | null;

/**
 * エージェント作成時のテンプレート（Rust の guild-domain が唯一の定義。Snapshot.templates で届く）。
 * 権限も作成時の既定値。
 */
export interface AgentTemplate {
  id: string;
  label: string;
  description: string;
  accent: TemplateAccent;
  builtinSkills: string[];
  /** この役割になる先頭タグ（全言語の表示名。defaults.tags の先頭はいまの言語のもの） */
  roleTags: string[];
  /** この役割の担当の書き出し（全言語。defaults.role はいまの言語のもの） */
  roleTexts: string[];
  defaults: AgentTemplateDefaults;
}

export interface AgentTemplateDefaults {
  tags: string[];
  /** 担当（Agent.role）の書き出し */
  role: string;
  /** 得意分野の書き出し（空でもよい） */
  expertise: string;
  permissions: Permissions;
  unmentioned: UnmentionedPolicy;
  consultable: boolean;
  canDelegate: boolean;
  autonomyEnabled: boolean;
}
