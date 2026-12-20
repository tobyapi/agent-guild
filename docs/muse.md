# Muse Spark backend

**実験対応・実API未検証。** readyはAPIキーとCLIの存在確認であり、接続成功を意味しない。

## Mac の Codex・Muse の会話とログイン

通常の会話は Codex CLI 0.167.0・0.172.0・0.177.3 で検証した。0.167.0・0.172.0 と、0.177.0 以降の正式版（プレリリースを除く）だけを起動する。0.177.0 以降も起動時に、MCP サーバーがないこと・sandbox が読み取り専用でネットワークなしであること・承認 never・作業場所の指示ファイルを読まないことを応答で確かめ、合わなければ起動を拒否する。毎回新しい一時ホームと会話を作り、権限スイッチに応じて AI ギルドの道具を登録する。Codex の公式 Web 検索はページを開く機能も含むため、検索と閲覧を両方許可したときに提供する。Muse は Web 閲覧と、Ollama Web Searchに対応する。この経路（app-server）は Muse と、読み取り専用の Codex が使い、コマンドと書き込みは出さない。Muse はコマンドを許していても常にこの経路で動く。v1.0.26 から、コマンドか書き込みを許した Mac の Codex は Windows・Linux と同じ SDK 経路（workspace-write まで）で動く（実 CLI での確認は未実施）。[各ツールの権限](role-permissions.md#macos-の通常の会話)

- **Codex デスクトップ方式**では、CLI のファイル式ログイン（通常は `~/.codex/auth.json`）を引き継ぐ。アプリの「ChatGPT でログイン」は通常の `codex login` を使うため、保存先は CLI 側の設定に従う。キーチェーンだけにログインを保存している場合は設定画面に案内が出る。設定で API キー方式を選ぶか、ファイルにもログインを保存する場合はターミナルから `codex -c 'cli_auth_credentials_store="file"' login` でログインする。
- **Codex の API キー方式**ではアプリの起動環境に `OPENAI_API_KEY` を設定する。**Muse** では同じ起動環境に `MODEL_API_KEY` を設定する。
- 両版の実 CLI とローカルの模擬 Responses サーバーで、全オフ、読み取りのみ、スキルのみ、閲覧のみ、全オフへの再変更を確認した。読み取りでは作業フォルダの試験ファイルの内容を返した。Codex は検索と閲覧の両方がオンのときに公式検索ツールを宣言した。これらの試験は合成したログイン情報を使用した。OpenAI・Meta の実アカウントでの会話、検索結果、添付画像、認証の更新はこの試験の対象外。

## ローカルHTTP検証（2026-11-09）

```powershell
./scripts/grok-wire/capture.ps1 -OutputDir D:/your-writable-test-directory -Backend muse
```

Grok用の検証器を共用する。Node.js 25以上とインストール済みの依存が必要だ。
出力先には検証専用の書き込み可能なフォルダを指定する。
接続先は127.0.0.1のみ、認証は固定ダミーキーであり、外部APIには転送しない。
Nodeからのspawn制限のため、実SDKが作った引数・環境を採取し、PowerShellから実CLIを起動する。
SDKの子プロセス起動そのものを通した統合試験ではない。

CLI 0.163.0 / SDK 0.167.0で2回のPOST `/v1/responses`を採取した。
`tool_choice:auto`、function形式・objectスキーマ・関数名の制約、
call_idに対応する結果返却、暗号化推論の再送、最終本文と完了イベントの受信を検査した。
初回にnamespace形式を検出したため、Museでも`features.multi_agent=false`を設定した。
CLIが無視した`model_supports_reasoning_summaries`は削除した。
模擬コマンドは環境のポリシーで拒否された。検査対象は拒否結果の返却であり、
コマンド実行成功やsandboxの実効性は未確認だ。

Metaによる要求全体の受理、引数deltaの結合、実ストリーム、画像、長い会話、
実APIのエラー・中断、他のCLIバージョンは未検証だ。
CLIはモデルメタデータが見つからずfallbackを使う。追加送信フィールドや
推論設定も含めた実API互換性は、このローカル検証では保証しない。
共通実行器ではprovider設定より共通設定を優先し、権限・秘密変数除外を保護する。

以下のSDKモックに関する説明に加えて、上記のローカルHTTP検証を実施済みだ。

Muse Spark は Codex CLI を通して Meta の Responses API へ接続する。macOS の通常の会話に適用する権限は [バックエンド別の権限](role-permissions.md#macos-の通常の会話) を参照。以下の SDK 経路の説明は Windows・Linux に適用する。
「設定 → AI 接続 → Muse Spark」を開く。Codex CLI と Meta の API キーが必要。Windows ではキーを保存できる。保存したキーがなければ、アプリ起動時の環境変数 `MODEL_API_KEY` を使う。Codex 用の認証方式、ChatGPT ログイン、`OPENAI_API_KEY` は Muse には使わない。バックエンド ID は `muse`。
APIキーは設定ファイルやbackendOptionsに保存せず、実行時の環境変数で渡す。
他社のキーはプロセス環境から除外し、子シェルには秘密変数を渡さない。
状態は`stateDir/muse-codex`に分離し、グローバルなCodex設定は変更しない。

対応モデルは`muse-spark-1.3`。空欄ならこれを選択する。
学習への入力利用条件が異なるcontributor版や、その他のモデルIDは実行前に拒否する。
推論の深さはminimal / low / medium / high / xhigh / max、既定はhigh。
APIキーの有効性や利用権限は実行時に判明する。probeは通信しない。

会話、画像、途中投稿、中断、ツール実行はCodex実行器を共用する。
Responsesの送受信、tool_choice:auto、ツール引数の処理、暗号化された推論の
引き継ぎはCodex CLIが担当する。アプリ独自のHTTP実装は追加していない。
権限の実行前チェック、sandbox、ネットワーク制御も既存Codexと同じ経路を通る。
readFilesやskillsを無効にした実行は拒否する。writeFilesにはrunCommands、
writeAnywhereにはwriteFilesとwebFetchが必要だ。MEMORY.md以外への書き込み制限など、
Codexのsandboxだけでは強制できない既存の限界も引き継ぐ。
Windows・Linux では Web 検索は未対応として実行前に拒否する。Web閲覧はネットワークを許可したシェル経由だ。

SDKをモック化したテストで設定、権限制御、キー分離、会話、中断、エラー秘匿を検証する。
実APIへのリクエストは行っていない。実際のHTTP形式、ツールdelta結合、call_idの対応、
暗号化推論の再送についてはSDKモックでは検証できず、CLIとMeta APIの実機互換性は未確認だ。

仕様の根拠:

- [Meta公式のCodex接続手順](https://dev.meta.ai/docs/coding-agents)
- [Meta公式のツール呼び出し仕様](https://dev.meta.ai/docs/tool-calling)

## API key settings

Keys can be saved, updated and deleted in Settings → AI connections → Muse Spark on Windows.
Saved keys take precedence over environment variables. See [backend-api-keys.md](backend-api-keys.md).
