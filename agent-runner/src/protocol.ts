// Rust(Tauri) ⇄ agent-runner(sidecar) の標準入出力プロトコル（1行1 JSON）。
// アプリに同梱して同時に出荷する「内部契約」。Rust は ready.protocolVersion の完全一致だけを確認する。
// 実例は contracts/runner/*.jsonl。Rust 側の対応は src-tauri/crates/runner-client。
//
// 規則:
// - run ごとに終端イベント（result か error）を必ずちょうど1回返す。時間切れは error{code:'timeout'}。
//   cancel されたら error{code:'cancelled'} を返す（中断が間に合わず完了したなら result でよい）。
// - probe は id を必須とし、backends の更新後に同じ id の result（text は空）か error を返す。
// - run は終端イベントの前に post（作業の途中の投稿）を 0 回以上返してよい。終端イベントのあとは送らない。
// - 未知の type の要求: id があれば error{code:'bad_request'} を返し、なければ stderr に記録して無視する。
// - 受け手は未知のフィールドを無視する。Rust は未知のイベントを無視し、id が null の error はログに残すだけ。
// - stdin が EOF になったら、全実行を中断して終了する（親が落ちても孤児にならない）。
// - stdout はプロトコル専用。console.log などは起動時に stderr へ向ける。
// - run の permissions は役割で決まる権限で、どのバックエンドにも同じものが届く（「その効果を許すか」）。
//   ランナーは、その中でバックエンドが守って使える操作だけをアダプタに渡す（capabilities と permissionRules で
//   取り除く。許可を足すことはしない）。それでも false の効果を確実に防げない組み合わせが残るなら、
//   黙って実行せず error{code:'unsupported_permission'} で拒否する。
//   記憶はアプリ（Rust）が返答の memory-ops から保存するので、ファイルを書けないバックエンドでも記憶を持てる。
//   書き込みを許していないエージェントに作業場所を書かせる例外は置かない（1ファイルに絞れる道具を持つアダプタだけが、
//   手書きのメモ MEMORY.md の読み書きを残している）。

export const PROTOCOL_VERSION = 10;

import type { ApprovalEvent } from './protocol-approval.ts';
import type { BackendSetup } from './protocol-backend.ts';
import type { RunUsage } from './protocol-payloads.ts';
import type { QuotaReading } from './protocol-quota.ts';

export type { RunnerRequest } from './protocol-requests.ts';

export type {
  ApiKeySpec,
  BackendSetup,
  CliUpdateResult,
  InstallGuide,
  LoginSpec,
  StartSpec,
  UpdateSpec,
} from './protocol-backend.ts';
export type { ImagePayload, RunUsage, SkillFilePayload, SkillPayload } from './protocol-payloads.ts';
export type { QuotaPeriod, QuotaReading, QuotaState, QuotaTokens, QuotaWindow } from './protocol-quota.ts';

export type PermissionKey =
  'webSearch' | 'webFetch' | 'readFiles' | 'readAnywhere' | 'writeFiles' | 'writeAnywhere' | 'runCommands' | 'skills';
export type Permissions = Record<PermissionKey, boolean>;

/**
 * 「when の操作は、requires もすべて許されているときだけ使える」という規則。アダプタが、単独では守れない操作
 * （隔離できないコマンドの実行など）を申告する。ランナー・Rust・React は同じ規則で、役割の権限から使えない操作を取り除く
 * （権限そのものは変えない。Rust はプロンプトの「できること」に、React は編集画面の表示に使う）。
 */
export interface PermissionRule {
  when: PermissionKey;
  requires: PermissionKey[];
}

/** 表示の言語。起動時は環境変数 GUILD_LANGUAGE（なければ・知らない値なら ja）、以後は setLanguage で変わる */
export type Language = 'ja' | 'en' | 'zh-Hans' | 'zh-Hant' | 'ko';

export type BackendStatus = 'ready' | 'needs_auth' | 'stopped' | 'unavailable';

export interface OptionSpec {
  key: string;
  label: string;
  description: string;
  type: 'string' | 'number' | 'boolean' | 'select';
  choices: string[];
  default: string | number | boolean | null;
}

/** 作業の途中の投稿のしかた: 'tool' は投稿用のツール（post）、'text' はツールを使う前の文章。Rust はプロンプトの案内を変える */
export type MidRunPost = 'tool' | 'text';

/**
 * 選べるモデル（id は run の model に渡す値、description はなければ空）。React はモデルと推論の深さの選択肢に使い、
 * Rust は保存時に深さがそのモデルで選べるかを確かめる。efforts は選べる深さ（浅い順。空なら選べない）、
 * defaultEffort は深さを選ばないときの深さ（null はバックエンドに任せる）
 */
export interface ModelSpec {
  id: string;
  label: string;
  description: string;
  efforts: string[];
  defaultEffort: string | null;
  /** アプリがOllamaへ道具を提供できるか（native または JSON）。省略時は非対応。 */
  tools?: boolean;
  /**
   * 選べる利用枠（Codex の Cyber のアクセスプログラム。例: standard・daybreak_blue）。省略時は枠を選べない。
   * standard を含まないモデル（daybreak_blue 専用など）は、枠を選ばなくてもその枠で動かす
   */
  accessPrograms?: string[];
}

/** backendOptions の推論の深さのキー（値は、選んだモデルの ModelSpec.efforts のどれか） */
export const EFFORT_OPTION = 'effort';

/** backendOptions の利用枠のキー（値は、選んだモデルの ModelSpec.accessPrograms のどれか。なければ既定の枠） */
export const ACCESS_PROGRAM_OPTION = 'accessProgram';

/** Windows の Claude でだけ申告する、エージェントごとの追加の同意。 */
export const WINDOWS_BASH_OPTION = 'windowsUnsandboxedBash';

export interface BackendInfo {
  id: string;
  label: string;
  /** 選べるモデル（分からなければ空。そのときモデルは自由入力で、深さは選べない） */
  models: ModelSpec[];
  /** モデルを選ばないときに使うモデル（空ならバックエンドに任せる） */
  defaultModel: string;
  /** このバックエンドが道具として持つ操作（ない操作は、権限があっても使えない） */
  capabilities: Permissions;
  status: BackendStatus;
  statusMessage: string;
  /** backendOptions の項目定義 */
  options: OptionSpec[];
  /** 単独では守れない操作の規則（run の権限からこの規則に反する操作を取り除いて実行する） */
  permissionRules: PermissionRule[];
  /** 互換実行を除いた場合に適用する追加の依存関係。 */
  strictPermissionRules?: PermissionRule[];
  /** どれかの組をすべて許すと、PC のどのファイルでも読めて外へも送れる（資料に紛れた指示で持ち出されうる。React が知らせる） */
  leakRisks: PermissionKey[][];
  /**
   * 役割で許可していなくても、このバックエンドでは止められない操作（OS の隔離の中では行える。React が編集画面で知らせる）。
   * 権限は役割で決まり、どのバックエンドでも同じだが、ここに挙げた操作だけは役割の権限より広く動きうる
   */
  unrestricted: PermissionKey[];
  /** Off のときバックエンドが実行を拒む操作。 */
  requiredPermissions?: PermissionKey[];
  /** 互換実行では作業場所外への書き込みに、同じ範囲の読み取りが付随する。 */
  legacyReadWithOutsideWrite?: boolean;
  /** 作業の途中でチャットに投稿する方法（途中では投稿できないなら null） */
  midRunPost: MidRunPost | null;

  /**
   * 道具を使うかどうかを切り替える設定（options にある真偽値の項目の key）。null なら役割の権限どおりに使う。
   * key があるときは、その設定が true で、選んだモデルが道具に対応している（ModelSpec.tools）ときだけ使う
   */
  toolsOption: string | null;
  /** この PC の中で動く（API の利用料がかからない） */
  local: boolean;
  /** このバックエンドでアイコンの枠を生成できる（Rust と React はこの申告だけを見る） */
  frameGeneration: boolean;
  /** Dedicated background renderer is available; omitted means unsupported. */
  backgroundGeneration?: boolean;
  themeGeneration?: boolean;
  /** アプリからのセットアップ（インストール・起動・ログイン・API キー）のうち、このバックエンドでできること */
  setup: BackendSetup;
}

export type ErrorCode =
  | 'auth' // 認証がない・失敗した
  | 'rate_limit'
  | 'model_not_found'
  | 'response_truncated'
  | 'response_blocked'
  | 'invalid_response'
  | 'timeout'
  | 'cancelled'
  | 'unknown_backend'
  | 'unsupported_permission' // 要求された制限を守れない
  | 'bad_request' // 不正なリクエスト・未知の type
  | 'internal';

/** runner → Rust */
export type RunnerEvent =
  | ApprovalEvent
  | { type: 'ready'; protocolVersion: number; runnerVersion: string; backends: BackendInfo[] }
  | { type: 'backends'; backends: BackendInfo[] }
  | { type: 'activity'; id: string; detail: string }
  /** 作業の途中の投稿（チャットにそのまま出す文章。振り分けはしない） */
  | { type: 'post'; id: string; text: string }
  | { type: 'usage'; id: string; usage: RunUsage }
  /** 利用枠の読み取り値（quota 要求の答えと、実行中に届いた知らせ。id はない。受け手はバックエンドごとに最新で置き換える） */
  | { type: 'quota'; readings: QuotaReading[] }
  | { type: 'result'; id: string; text: string }
  | { type: 'skillObservation'; id: string; name: string | null; sequence?: number; toolCallId?: string }
  | { type: 'error'; id: string | null; code: ErrorCode; message: string };
