// プロトコルの型のうち、バックエンドごとの違いの申告（BackendInfo の setup）。protocol.ts から再公開する。
// Rust（runner-client の protocol/setup.rs）と同じ JSON。

export interface BackendSetup {
  /** 認証方式を選べる場合だけ、現在の方式を申告する */
  authMode?: 'desktop' | 'api';
  /** 手動で導入する CLI。コマンドは案内とコピー専用 */
  manualCli?: { binary: string; docsUrl: string; loginCommand?: string };
  /** 使えない（unavailable）ときに出す、CLI のインストールの案内（なければ null） */
  install: InstallGuide | null;
  /** 止まっている（stopped）ときに、アプリから起動できる（できないなら null） */
  start: StartSpec | null;
  /** アプリからログインを始められる（login 要求を受け付ける。できないなら null） */
  login: LoginSpec | null;
  /** アプリに API キーを保存できる（apiKey 要求を受け付ける。できないなら null） */
  apiKey: ApiKeySpec | null;
  /** 利用者の環境に入っている CLI を、アプリから更新できる（updateCli 要求を受け付ける。省略時はできない） */
  update?: UpdateSpec;
}

/** 更新のボタン。signal は AI が a2ui ブロックに書ける合図の名前（実行するものは、アダプタの中で決める） */
export interface UpdateSpec {
  /** 更新する CLI の名前（ボタンとお知らせに使う） */
  cli: string;
  signal: string;
}

/** updateCli の result の text（JSON）。busy は使用中・更新中なので始めなかった */
export type CliUpdateResult =
  { status: 'busy' } | { status: 'updated'; before: string; after: string } | { status: 'latest'; version: string };

/** CLI の公式インストーラー（macOS・Linux 用のシェルスクリプト）。Rust が取得して実行する */
export interface InstallGuide {
  /** 入れる CLI の名前（例: 「Claude Code」） */
  cli: string;
  /** 配布元（例: 「Anthropic」） */
  publisher: string;
  /** インストーラーの URL（https） */
  scriptUrl: string;
  /** インストーラーを実行するシェル（絶対パス） */
  shell: string;
  /** 入る実行ファイルの名前（~/.local/bin の中。あればインストール済みとみなす） */
  binary: string;
  /** インストーラーに渡す環境変数。値の `{bin}` はインストール先（~/.local/bin）に置き換わる */
  env: Record<string, string>;
  /** 公式の手順のページ */
  docsUrl: string;
  /** ターミナルからログインするときのコマンド */
  loginCommand: string;
  /** Windows の案内用。アプリからは実行しない */
  windowsCommand?: string;
}

export interface StartSpec {
  /** 起動する macOS のアプリ（bundle ID） */
  macBundleId: string;
}

export interface LoginSpec {
  /** ログインのボタンの文言 */
  label: string;
  /** ログインを待っている間の案内 */
  waiting: string;
}

export interface ApiKeySpec {
  /** 保存したキーがないときに使う環境変数の名前 */
  envVar: string;
  issuer?: string;
  url?: string;
}
