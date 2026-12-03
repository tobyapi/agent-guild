# 役割で決まる権限と、バックエンドごとの守り方

## 考え方

- **権限は役割（先頭タグ）だけで決まる**。同じ役割なら、Claude・Codex・Grok・Muse・Ollama のどれを選んでも同じ権限になる。保存する値、Snapshot の `permissions`、ランナーへ渡す run の `permissions` のどれも、バックエンドでは変わらない。役割の表は guild-domain の `agent/templates.rs` だけにある。
- **バックエンドは権限を広げない**。アダプタは渡された権限の範囲で動き、そのバックエンドが守れない操作は使わない（取り除く）。権限を足して使えるようにすることはしない。
- **バックエンドで違ってよいのは次の2つだけ**で、どちらも権限とは別のものとして画面に出す。
  - その AI では使わない操作（実効権限に入らないもの）: 道具がない（`capabilities`）、単独では守れない（`permissionRules`）、道具を有効にしていない（Ollama）。
  - その AI では止められない操作（`unrestricted`）: 役割で許可していなくても、仕組みの制約で行えてしまうもの。

| | 何で決まるか | 使う場所 |
|---|---|---|
| 権限 | 役割だけ | 保存・Snapshot・ランナーへの依頼・編集画面の「許可している操作」 |
| 実効権限（使える操作） | 権限 ∩ バックエンドの `capabilities`、`permissionRules` で取り除いたもの。権限の部分集合 | プロンプトの「できること」・スキルの準備・編集画面の注意の札 |
| 止められない操作 | バックエンドの `unrestricted` のうち、役割で許可していないもの | 編集画面の注意の帯 |

同じ規則を3か所で使い、共有の実例（`contracts/behavior/role-permissions.json`）で一致を検査する: Rust（`usable_permissions`）・ランナー（`usablePermissions`。Dispatcher がアダプタに渡す前に絞る）・TypeScript（`supportedPermissions`）。ランナーは Rust の計算を信用せず、自分でも絞る。256通りの権限すべてについて、絞った結果が渡された権限を超えないことと、各アダプタが守れる組み合わせになることをテストしている（`agent-runner/src/backends/usable-permissions.test.ts`）。

## チャンネルの作業場所

全チャンネルが shared（エージェントごとの作業場所）を使う。旧 folder・global の保存値も shared として読み、役割の権限を適用する。旧 folder だけの読み取り・書き込み先の制限、スキル禁止、Ollama のコマンド禁止、未対応バックエンドの実行拒否は廃止した。Codex・Grok・Muse の読み取りは下記の shared の制約に従い、相談相手の MEMORY.md を folder 専用に拒否する処理もない。エージェント共通のメモを使い、旧チャンネル専用データはディスクに残す。

## 役割の権限

| 役割 | Web 検索・閲覧 | 読み取り | 書き込み | コマンド | スキル |
|---|---|---|---|---|---|
| 作業者 | ○ | PC 全体 | PC 全体 | ○ | ○ |
| 発案者 | ○ | 作業フォルダ | 作業フォルダ | ○ | ○ |
| 専門家・マネージャー | – | PC 全体 | 作業フォルダ | ○ | ○ |
| 箱庭作業者 | – | 作業フォルダ | 作業フォルダ | ○ | ○ |
| 役割なし | – | 作業フォルダ | – | – | ○ |

箱庭作業者はアプリの役割名。OS による隔離の有無と範囲は、下表のバックエンドと実行環境に従う。

Claude のコマンドは役割を問わず「作業フォルダへの書き込みだけ・ネットワークなし」に閉じ込められるときにだけ使う。閉じ込められない PC では使わない。

## バックエンドごとの守り方（2026-11-30 時点）

| | 読み取りの範囲 | 書き込みの範囲 | ネットワーク | コマンド |
|---|---|---|---|---|
| Claude | パスの判定で守る（canUseTool と PreToolUse。秘密の場所は除く） | パスの判定で守る | 道具の有無で守る | 認証環境を継ぐ内蔵 Bash は渡さない。すべての役割に、共通の隔離（MXC。command-sandbox.md）が使える Windows 11 でだけ、隔離の中で動くコマンドの道具を渡す。使えない PC では使わない |
| Codex・Muse | **Windows の標準の隔離では絞れない**（下記）。秘密の場所も読める | sandbox で守る（作業場所だけ。%TEMP% も除く） | sandbox で守る | 止められない（シェルが作業の手段）。sandbox の中でだけ動く |
| Ollama | 道具の実装で守る（macOS は Seatbelt の中、ほかの OS はパスの判定。作業場所と readableDirs だけ） | 同左（作業場所だけ。PC 全体への書き込みは macOS だけ） | Web の道具がない。コマンドのネットワークも禁止 | OS の隔離の中でだけ使う: macOS は Seatbelt の中の単一プロセス、Windows 11 は MXC の中の PowerShell（command-sandbox.md）。隔離が使えない PC では使わない |

この PC（Windows）で確かめたこと:

- Codex CLI 0.163 の `codex sandbox`（モデルは呼ばない）で、標準（unelevated）の隔離を試した。作業場所と %TEMP% への書き込みは通り、ネットワークは拒否され、**読み取りはどこでも通った**（ホームの設定ファイルも読めた）。読み取り先を絞る権限プロファイル（`[permissions.<name>.filesystem]` の `:minimal` や `"deny"`）を指定すると、`Restricted read-only access requires the elevated Windows sandbox backend` で起動を拒否された。読み取りを絞るには、管理者の設定が要る elevated 版の隔離が必要。
- Claude Code の公式資料では、Bash の隔離（`sandbox`）は macOS・Linux・WSL2 が対象で、ネイティブの Windows ではコマンドは隔離されずに動く（`failIfUnavailable` を付けると起動時に終了する）。

そのため Windows では、役割ごとに次の差が残る。権限は同じだが、**使える操作と止められない操作が違う**。

- Claude: 隔離（MXC）が使える Windows 11 では、すべての役割が隔離の中でコマンドを使える（書けるのは作業フォルダだけ・通信なし。コマンドから読めるのは作業フォルダと相談元だけで、PC 全体の読み取りはファイル道具で行う）。隔離が使えない PC ではコマンドを使わない（権限より狭い）。読み取りは権限どおりに守れる。
- Codex 系: 作業フォルダの外も読める（発案者・箱庭作業者では権限より広い。専門家・マネージャーでも秘密の場所を除けない）。コマンドの通信が制限されていても、フォルダ外で読めた内容は会話の本文やほかのメンバーへの依頼に含まれ得る。Web の道具が使える作業者・発案者では、検索語などを通じて外部にも送られ得る。
- Ollama: ファイルの読み書きとスキルは使える（道具を有効にしたとき）。コマンドは、隔離（MXC）が使える Windows 11 では使え、使えない PC では使わない。作業者の作業フォルダの外への書き込みは使わない（権限より狭い）。

## プロンプトに紛れた指示・暴走への備え

- 権限を足して使えるようにする経路をなくした（以前は、守れない組み合わせを保存時に止めるかわりに、利用者が権限を足して通すことができた）。守れない操作は、権限を変えずに取り除く。
- ランナーは、アダプタに渡す前に必ず絞る（Dispatcher）。新しいアダプタも、申告した `capabilities` と `permissionRules` を超える操作は受け取らない。絞ったあとにも守れない組み合わせが残れば、実行を拒否する。
- プロンプトの「できること」には実効権限だけを書く（使えない操作を試させない）。
- 役割で許可していないのに止められない操作は、隠さずに編集画面で知らせる。
- Claude はパスと操作を確認し、秘密の場所を除外する（secret-read-exclusion.md）。登録した道具だけを許し（connector-tool-policy.md）、秘密らしい環境変数を除く。
- Claude の最大ターン数はエージェントごとに設定できる。空欄なら回数の上限はない。手動停止と1回の実行につき30分の時間制限は、ターン数の設定にかかわらず有効。

## Ollama の道具を Windows・Linux でも使う（実装済み）

ファイルの読み書き・一覧とスキル・途中の投稿は、Seatbelt のない OS でも使う。Seatbelt 版と同じ確認（判定した実体そのものだけを開く・ハードリンクを断る）を、ランナーの中で行う（`ollama/local-file.ts`。詳しくは ollama-tools.md）。コマンドと PC 全体への書き込みは OS の隔離が前提。Windows 11 で共通の隔離（MXC）が使えるときはコマンドをその中で行う（command-sandbox.md）。PC 全体への書き込みは macOS だけで使う。

## Claude の役割のコマンド（実装済み）

共通の隔離が使える PC では、Claude のすべての役割に、隔離の中で動くコマンドの道具（`mcp__guild__run_command`）を渡す。Claude 内蔵の Bash は登録せず、隔離が使えない PC ではコマンド機能そのものを申告しない。隔離が使えるかはランナーの起動時に確かめる（`claude/rules.ts`。詳しくは command-sandbox.md）。

## 残る差を縮めるには（未実装）

どれも実際のモデルでの検証が要るので、まだ入れていない。Windows の隔離は、Codex CLI も使っている MXC（Microsoft eXecution Containers）を共通の部品として持った（command-sandbox.md）。Codex の従来方式（制限つきトークン）は、管理者設定なしでは読み取り先を絞れず、通信も実際には止まらないことをこの PC で確かめたので、参考にしない。

1. **Codex 系の読み取りを絞る**: Codex に MXC を使わせ（`windows.sandbox = "mxc"`）、権限プロファイル（`default_permissions` と `[permissions.<name>.filesystem]`）で、読み取りを作業場所と readableDirs（専門家・マネージャーは PC 全体から秘密の場所を除いたもの）に限る。この PC では、Codex CLI の `sandbox` コマンドで読み取りの制限が効くことを確かめた。効く環境では `unrestricted` から readAnywhere を外せる。`sandbox_mode` とは併用できないので、sandbox の指定をプロファイルに置き換える必要がある。
2. **Ollama の作業フォルダの外への書き込みを Windows でも使う**: ファイル操作を共通の隔離の中で行えば、macOS の Seatbelt と同じく OS が範囲を守る形にできる。
3. **macOS・Linux でも共通の隔離を使う**（Claude のコマンドは、macOS・Linux では使えないまま）: MXC は macOS（Seatbelt）と Linux（bubblewrap）にも対応しているが、試していない。macOS の Ollama は自前の Seatbelt の設定を使い続けている。

Grok: direct search/read-only runner on all OSes. Known-secret exclusions and single-link file checks apply. Writes, commands and MEMORY updates have no exception. Existing agents are restricted at execution time; saved role grants remain unchanged. See [grok.md](grok.md).

DeepSeek / Gemini (Developer API): 共通の読取専用ツールで役割の権限を守る。ファイルの読取範囲・秘密の場所・リンクと公開 URL の検査は Grok と共有する。検索・書込・コマンド・MEMORY.md 更新は提供しない。保存済みの役割権限は変えず、実行時に対応範囲へ絞る。詳しくは [deepseek-gemini.md](deepseek-gemini.md)。
