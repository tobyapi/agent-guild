# バックエンドのAPIキー設定

「設定 → AI 接続」で使うツールを開く。エージェントの「AI と権限」からも、選択中のツールの接続設定を開ける。Claude Code と Codex CLI は「アカウント」と「API キー」を切り替え、API キーを選んだときにだけ入力欄を開く。Antigravity（agy）と Grok Build（grok）でログインボタンがある場合は「API キーの設定」を展開する。Grok・Muse Spark・DeepSeek・Gemini は API キーを使う。キーの発行元・取得先・環境変数名は `BackendInfo.setup.apiKey` の申告を使う。

Claude と Codex の方式は `settings.json` の `backendAuthModes` にバックエンド ID ごとに保存する。未指定時は `desktop` として扱う。起動・再起動時は `GUILD_BACKEND_AUTH_MODES` で方式だけをランナーに渡し、最初の `ready` に反映する。切替時は Tauri の `set_backend_auth_mode` で保存し、同じ sidecar 要求を送り、対象ツールの状態が更新されるまで待つ。`desktop` では Claude Code / Codex CLI のログインを使い、`ANTHROPIC_API_KEY` / `OPENAI_API_KEY` を子プロセスへ渡さない。`api` では保存したキーを優先し、なければ環境変数を使う。どちらにもキーがなければ `needs_auth`。
入力はpasswordフィールドで伏せ字にし、送信開始時と画面を閉じたときに入力値を破棄する。
保存済みキーを読み戻して画面に表示する機能はない。

- 優先順位は、保存済みキー → アダプタが申告した環境変数（`setup.apiKey.envVar`。Grokは`XAI_API_KEY`、Museは`MODEL_API_KEY`、DeepSeekは`DEEPSEEK_API_KEY`、GeminiとAntigravityは`GEMINI_API_KEY`、Grok Buildは`XAI_API_KEY`）。Antigravity と Grok Build は、保存済みキーがなければ CLI に保存済みのログインを環境変数より先に使う。Geminiは`GOOGLE_API_KEY`を参照しない。Vertex AIは対象外。
- 削除すると保存済みキーだけを消す。環境変数が残っていれば、引き続き認証に使う。
- キーはprobeと実行開始のたびに読み直す。変更完了後の次の実行から反映する。
  実行中のSDKは開始時のキーを保持する。環境変数自体の変更にはアプリの再起動が必要。
- 保存先はWindows資格情報マネージャーの汎用資格情報。
  名前は`AI-Guild/backend-api-key/<バックエンドのID>`で、バックエンドごとに分ける。
  現在のWindowsユーザー・端末で永続化し、アプリのデータフォルダやSQLiteには保存しない。
  同じWindowsユーザーのアプリインスタンス・データフォルダ間ではキーを共有する。
- 現在、安全な保存に対応するのはWindowsのみ。他OSは従来の環境変数認証を使う。
- Windows PowerShellの固定プログラムから`CredReadW`／`CredWriteW`／`CredDeleteW`を呼ぶ。
  キーは標準入力で渡し、引数・スクリプトソース・通常設定・ログへ埋め込まない。
  ヘルパーの標準エラーや生の例外は公開しない。IPCの状態応答はsourceとsupportedのみ。
  操作はバックエンドごとに直列化し、タイムアウトは15秒。
- 資格情報ストアを読めないときは認証エラーにする。別のキーへの切り替えや平文保存はしない。
  PowerShellの制限言語モードやアプリ制御でAdd-Typeが拒否される環境では利用できない。
- OSの同一ユーザー権限を持つ別プロセスからの取得を防ぐ機構ではない。
  既存のエージェントsandboxの制約は`grok.md`と`muse.md`を参照する。

APIキーは1行・UTF-8で2560バイト以内。空白だけのキーや改行・NULを拒否する。
保存時に前後の空白を除く。画面の成功表示は保存の完了を示し、API接続の成功を示さない。

## 契約と検証

React → Rust: `backend_api_key({ backendId, action, key? })`。
actionはstatus／set／deleteで、setだけkeyを渡す。
戻り値は`{"source":"saved|environment|unset","supported":true|false}`形式のJSON文字列。
Rust からランナーに `apiKey` を送る。`status` では状態だけを返す。`set` / `delete` に成功したら対象ツールだけを検査し、`backends` に一覧を載せてから `result` を返す。全ツールを検査するのは起動時、言語の変更時、手動の再確認時など。
`contracts/runner/requests.jsonl`に、秘密を含まないstatus要求の実例がある。

Vitestで保存・更新・削除・環境変数への復帰・バックエンド分離・操作順序・エラー秘匿を検査する。
SDKモックで実行ごとのキー再読込と他方のキー除外を検査する。
Windows資格情報ストアとTauri画面の実機での往復は未検証。有料APIは呼び出していない。

Windows APIの構造体と永続化の根拠:
[Microsoft CREDENTIALW](https://learn.microsoft.com/en-us/windows/win32/api/wincred/ns-wincred-credentialw)、
[Microsoft CredWriteW](https://learn.microsoft.com/en-us/windows/win32/api/wincred/nf-wincred-credwritew)。
