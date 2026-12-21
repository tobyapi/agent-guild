# AIギルド

[English](README.md) | **日本語** | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [한국어](README.ko.md)

人間と AI エージェントが、チャンネルで会話しながら一緒に仕事をするデスクトップアプリです。
Claude、Codex、Ollama、DeepSeek、Gemini などのモデルを仲間として登録し、Slack のようなチャンネルで呼びかけたり、仕事を割り振ったりできます。

> v1.0.3 に更新すると、今いるマネージャーも、ふだんは短くやさしく答えます。「詳しく」と頼むと、その返事だけ詳しくなります。[v1.0.3 の変更点](docs/releases/v1.0.3.md)
>
> v0.1.28 から更新すると、初回起動時に DB をバックアップして変換します。それより前の版をお使いの方は、先に v0.1.28 で同じデータフォルダを一度開いてください。[更新手順とバックアップの場所](docs/releases/v1.0.0.md)

図鑑のアバターに使用する ZipZipPipe のイラストは、MIT ライセンスの対象外です。

## できること

- **チャンネルで会話する**: `@名前` で呼びかけると、そのエージェントが答えます。メンションのない発言に誰が答えるかは、エージェントごとに決められます。
- **エージェントを作る**。名前・アバター・役割・性格・口調・得意分野と、使うバックエンド・モデルを設定します。「作業者・発案者・専門家・マネージャー」の4つの役割から選べます。まずは作業者1人で始め、必要なときに仲間を加えます。
- **エージェントの権限**。役割ごとに初期値があります。エージェント設定で8項目を切り替え、選択したバックエンドでの利用可否を確認できます。
- **相談と割り振り**: 作業者が調べながら制作・確認を進め、必要なときに発案者へ案出し、専門家へ評価を頼めます。マネージャーは分担が要るかを判断し、結果を確かめてまとめます。
- **チャンネルの運用統計**。チャンネル右上から過去の割り振りと結果報告率を確認できます。新しい実行については、モデル別に時間、取得できたトークン数、推定 API 費用を集計します。
- **役割に合う内蔵スキル**: 作成・役割変更時に、発案者には発想転換・内省、専門家には協働・批評、マネージャーには仕事の割り振りと結果の統合・振り返り・聞き手に合わせた説明（ELI5）の手引きが付きます。専門家の協働ルールは、スキル欄から外しても専門家である間は毎回適用されます。
- **スキル**: Agent Skills（`SKILL.md`）の形式で手引きを持たせられます。手元のスキルのフォルダから追加することもできます。
- **自分から動く**: 決めた間隔で、エージェントが自分から調べものや提案をします。
- **記憶**: エージェントごとの作業フォルダにある `MEMORY.md` に、次回以降のためのメモを残します。

## 本文の表現用書式

チャットに `[手順書](<D:/資料/作業 手順.md>)` のように書くと、手順書をクリックして既定のアプリで読めます。Shift＋クリックでフォルダに表示できます。

Markdown に加えて、チャット本文の一部を次のように組版できます。

- `:t[あのー]{color=red size=2.5 rotate=180 weight=bold}`：色、文字サイズ（em 倍率）、回転角（度）、太さを指定する。色は red などの基本色か `#rgb` / `#rrggbb`。
- `:chars[ぎゅう]{bend=6 drift=0.3}`：文字ごとに角度と横位置を変える。`rotate="0 5 10" dx="0 0.2 0.4" dy="0 0 0.2"` で個別指定もできる。数値は角度が度、位置が em。
- `:path[曲がる]{d="M0,80 C100,20 200,20 300,80" size=1.4}`：SVG の経路に文字を沿わせる。
- `:::layout{vertical rotate=-8}` から `:::` まで：空白と改行を保持し、自動折り返しを止める。`vertical` は縦書き。範囲内でも通常の強調と上の書式を使える。横書きは `:::layout{rotate=-8}`。

大きさは 0.5～5、角度は -360～360、文字ごとの移動は -20～20 em。範囲外の値や不正な書式は文字として表示します。コード内では解釈しません。

## 必要なもの

配布版にはランナー用の Node.js が入っています。使うバックエンドに合わせて準備してください。

使いたいツールを「設定 → AI 接続」で開きます。Windows では API キーを資格情報マネージャーに保存できます。ほかの OS では、画面に表示される環境変数を設定してアプリを再起動してください。

DeepSeek と Gemini は「設定 → AI 接続」で API キーを設定し、エージェントでモデルを選びます。Gemini は Developer API に対応します。どちらも許可されたファイルや Web ページを読めます。macOS では検索を許可し、必要な設定を済ませると Ollama Web Search も使えます。画像、ファイルの書き込み、コマンド実行には対応していません。対応範囲と接続確認の意味は [DeepSeek / Gemini](docs/deepseek-gemini.md) を参照してください。

- [Claude Code](https://code.claude.com/docs/ja/quickstart) と [Codex CLI](https://learn.chatgpt.com/docs/codex/cli#install-codex) はアカウントか API キーを選べます。macOS ではアプリ内から CLI を導入できます。Windows と macOS ではログインボタンからブラウザー認証を始められます。
- Antigravity（agy）と Grok Build（grok）は CLI を使います。Windows ではログインと API キーの両方に対応します。Antigravity は macOS でも、Antigravity のアプリ（またはターミナルの agy）でログインしていれば、キーなしで使えます。Grok を選ぶと xAI の API を直接使います。
- [Muse Spark](docs/muse.md) は Codex CLI と Meta の API キーを使います。実験対応で、実際の API 接続は未検証です。
- **Ollama**。「エージェントを追加」で **Ollama（この PC）** を選ぶと、Gemma や DeepSeek など、インストール済みの会話モデルを選べます。Mac で停止中なら **Ollama を起動** を押すとモデル一覧が自動で更新されます。画像対応のモデルには添付画像も渡せます。モデルを追加した直後は「設定 → AI 接続 → すべて再確認」で一覧を更新できます。[Ollama](https://ollama.com/)

Claude と Codex の利用料は、それぞれのサービスのアカウントに対して発生します。

## 動かす

インストーラー（Windows x64・macOS Apple Silicon）は [GitHub のリリース](https://github.com/tobyapi/agent-guild/releases) から無料でダウンロードできます。ソースからビルドして動かすこともできます。

ビルドには Node.js 24、[Rust](https://www.rust-lang.org/)（1.89 以降）、[Tauri の前提ソフト](https://tauri.app/start/prerequisites/)（Windows なら WebView2 と Visual Studio Build Tools、macOS なら Xcode Command Line Tools）が要ります。

```bash
npm install
node scripts/stage-node.mjs
npm run app
```

開発モードのランナーと `npm test` は、`GUILD_NODE` に指定した絶対パス、`node scripts/stage-node.mjs` で配置した公式 Node.js v22.23.4、PATH の `node` の順に使います。PATH を使うときは警告を出します。

初めて起動すると、あなたの名前、スキルのフォルダ、データの保存先を決めるダイアログが出ます（どれもあとから設定で変えられます）。ロビーには作業者の「ミナト」が1人います。「設定 → AI 接続」で Codex を準備すると、話しかけられます。

### コマンド

| コマンド | 内容 |
|---|---|
| `npm run app` | アプリを開発モードで起動する |
| `npm run dev` | 画面だけをブラウザで起動する（バックエンドはモック。`?mockSetup=1` で初回設定、`?mockDemo=1` でサンプル会話、`?mockBoot=missing` で復旧画面を表示） |
| `npm run bundle` | 配布用のアプリとインストーラーを作る |
| `npm run format` | コードを整形する（TS・CSS は Prettier、Rust は cargo fmt） |
| `npm run check` | 整形の確認・型チェック・lint・保守性の検査・テスト・clippy・Rust のテストをまとめて実行する |

GitHub Actions（[.github/workflows/build.yml](.github/workflows/build.yml)）で、Windows（x64）と macOS（Apple Silicon）のインストーラーを作れます（手動実行か `v*` のタグの push で動きます）。タグのビルドでは、自動アップデート用の署名と `latest.json` も作り、下書きのリリースに添付します。リリースを公開すると、配布済みのアプリが新しい版を見つけます（仕組みと手順は [docs/design.md](docs/design.md) の「アプリの更新」）。`npm run check` は、main への push とプルリクエストのたびに GitHub Actions（[.github/workflows/check.yml](.github/workflows/check.yml)）でも走ります。

ローカルでは変更に関係するテスト・型チェック・lint だけを選びます。文書だけの変更は差分の確認で十分です。全チェックはふだん CI に任せ、広範囲の変更など必要なときだけ手元で実行します。詳しくは [CLAUDE.md](CLAUDE.md) の「ローカルでの検証」を参照してください。

## 安全について

エージェントは、あなたの PC の上で、あなたと同じ権限で動きます。許可する権限は、任せる仕事に必要な分だけにしてください。

- バックエンドが対応していない権限の組み合わせも保存できます。実行時に使える操作を絞り、個別に指定した制限を守れない場合はエージェントの起動を拒否します。
- 「コマンドを実行」「作業フォルダの外にも書く」は、ファイルの削除や外部への送信もできてしまう強い権限です。編集画面で注意を出します。
- Web ページやファイルに紛れた指示（プロンプトインジェクション）への備えとして、エージェントに資料の扱い方を伝え、ファイルを読んで外へ送れてしまう権限の組み合わせには警告を出します。秘密らしい名前の環境変数はコマンドに渡しません。Claude はコマンドを実行できません。既定では、Web ページを開く前や作業フォルダの外に書き込む前に、小さいモデルで依頼に沿っているかを確かめ、怪しければ止めます。
- これらの仕組みで被害は減らせますが、完全には防げません。大事なデータや秘密を扱うときは、権限を絞ったエージェントを使ってください。

## データの保存先

チャンネル、エージェント、会話、作業フォルダは、データフォルダ（既定ではアプリのデータの場所。設定で変えられます）に保存します。マシンごとの設定（データフォルダの場所・スキルのフォルダ）は、OS のアプリの設定の場所にある `settings.json` に保存します。

## 開発者向け

- 仕様・IPC の契約・実行のしかた・データフォルダ: [docs/design.md](docs/design.md)
- コードの構造と拡張のしかた: [docs/architecture.md](docs/architecture.md)
- 見た目の指針: [docs/ui-design.md](docs/ui-design.md)
- 開発の方針と保守性の検査: [CLAUDE.md](CLAUDE.md)

構成は React（画面）、Rust / Tauri（アプリの本体）、agent-runner（各バックエンドでエージェントを動かす Node のプロセス）の3つです。

## Code signing policy

Windows のインストーラーへのコード署名は、[SignPath Foundation](https://signpath.org/) の無料のプログラムに申請中です。承認されるまでは署名していません。何に、どう署名するか、担当者、プライバシーの方針は [Code signing policy](CODE_SIGNING_POLICY.md) にまとめています（英語）。設定と手順は [docs/code-signing.md](docs/code-signing.md)。

## プライバシー（Privacy policy）

このアプリは、利用者が求めたとき以外、情報をほかのネットワーク上のシステムへ送りません。例外は次のとおりです（英語の全文は [Code signing policy](CODE_SIGNING_POLICY.md#privacy-policy)）。

- **更新の確認**: 起動時・アプリに戻ったとき・通信が戻ったときと5分ごとに、GitHub のリリース（`https://github.com/tobyapi/agent-guild/releases/latest/download/latest.json`）から新しい版があるかを確かめます。送るのは通常の HTTPS のリクエストだけで、会話やファイルの中身は送りません。「設定 → アプリの更新」の「新しい版を自動で確認する」をオフにすると、［更新を確認］を押したときだけ確かめます。
- **AI のバックエンド**: エージェントに話しかけると、そのエージェントに設定したバックエンド（Claude Code・Codex CLI・Ollama など）に会話を渡します。送り先とデータの扱いは、それぞれのサービスのプライバシーポリシーに従います。Ollama（この PC）のモデルは端末内で推論します。macOS で道具の利用と Web 検索を許可すると、検索のたびに検索語を外部の Ollama Web Search（ollama.com）へ送信します。Web 閲覧を許可してページを開くと、そのサイトに接続します。
- **キャラ図鑑**: 図鑑の選択画面を開いたときだけ、画像を図鑑のサイトから取得します。

## ライセンス

ソフトウェアは [MIT](LICENSE) です。参加するときは [行動規範（Code of Conduct）](CODE_OF_CONDUCT.md) を守ってください。

## 謝辞

エージェントの「キャラ図鑑」は Gender Swap AI のキャラクター図鑑を参照しています。キャラクターイラストを公開している ZipZipPipe さんと、DeepSeek の原キャラクターを制作した上善无形さんに感謝します。[AI 擬人化キャラクター図鑑](https://genderswapai.com/ja/ai-gijinka) · [ZipZipPipe](https://space.bilibili.com/4168597/dynamic)

[キャラクター図鑑](https://genderswapai.com/ja/ai-gijinka)から画像を取得します。エージェントのアバターは顔を正方形に切り抜きます。図鑑から選ぶマスコットは全身画像の背景を端末内で除去します。JEV は元の透過を維持します。選んだ画像は端末に保存します。

図鑑のキャラクター画像はアプリの MIT ライセンスの対象外です。商用利用はできません。[ZipZipPipe の利用条件](https://www.pixiv.net/artworks/148186519)では作者名の表示が必要です。DeepSeek は上善无形と ZipZipPipe の作品で、[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) が適用されます。JEV の利用条件の記載は見つかっていません。このアプリでは、ほかのキャラと同じく作者名の表示・商用利用不可として扱います。作者、元の投稿、変更点は **設定 → アプリ → ライセンス表記** に記載しています。
