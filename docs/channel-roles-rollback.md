# チャンネルごとの役割（版14）を版13 に戻す

版14 は、データベースに `channel_roles` 表（チャンネルごとの役割）を1つ足すだけの版です。ほかの表の形は版13 と同じです。版14 のアプリで一度開いたデータは、版13 のアプリ（1.0.30 まで）では開けません。戻すときは、下の手順で表を消して版の番号を13 に戻します。

## 戻すと消えるもの

- 左のサイドバーで変えた、チャンネルごとの役割（ドラッグ・Alt+↑/↓ で変えたもの）。
- 「役割なし」にした設定と、札「前の設定」の区別。
- 版14 で作ったチャンネル・エージェントに付いた役割の行。

戻したあとは、どのチャンネルでも、エージェント本人の保存値（`agents` 表の「名前なしで返事」「相談相手」「割り振り」と先頭タグ）で動きます。3つのスイッチは、版14 の編集画面からは変えられないので、ふつうは版14 に上げた時点の値のままです。版14 で先頭タグを変えた人は、変えたあとのタグで動きます。

## 残るもの

`channel_roles` 以外のすべて（メッセージ・エージェント・チャンネル・記憶・添付など）。版14 のアプリで増えたメッセージやエージェントも、版13 の形のまま残ります。

## 手順（Windows・Git Bash の例）

1. アプリを閉じる（データフォルダの `.lock` が消えるまで待つ）。
2. データフォルダの写しを取る。データフォルダは、設定の「データの保存場所」か、`%APPDATA%\com.agentguild.app\settings.json` の `dataDir` で分かる。

   ```sh
   DATA='D:/agent-guild-data'          # 自分のデータフォルダに置き換える
   mkdir -p "$DATA/backups/before-v13-rollback"
   cp "$DATA"/guild.db* "$DATA/backups/before-v13-rollback/"
   ```

3. 表を消して版を13 に戻す（`sqlite3` が無ければ下の Python 版）。

   ```sh
   sqlite3 "$DATA/guild.db" "DROP TABLE channel_roles; PRAGMA user_version = 13;"
   # または
   python -c "import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.executescript('DROP TABLE channel_roles; PRAGMA user_version = 13;'); c.close()" "$DATA/guild.db"
   ```

4. 確かめる。`13` と出ればよい。

   ```sh
   sqlite3 "$DATA/guild.db" "PRAGMA user_version;"
   ```

5. 版13 のアプリを起動する。

この2文で版13 の形（アプリが開くときに照らすスキーマの指紋 `STRUCTURE_V13`）に戻ることは、試験 `the_rollback_sql_in_the_docs_restores_the_version_13_structure`（`src-tauri/src/infrastructure/sqlite/tests/channel_roles_upgrade.rs`）で確かめています。版14 のアプリでもう一度開くと、そのときの本人の保存値で全チャンネルに行を作り直します（サイドバーで変えた役割は戻りません）。

## いつものデータを版14 に上げずに試す

開発版も、設定の `dataDir` を見ていつものデータを開きます。試すときは環境変数 `GUILD_DATA_DIR` で写しを指してください（`src-tauri/src/bootstrap/paths.rs`。環境変数が設定より優先されます）。

```sh
COPY='D:/guild-try-v14'
mkdir -p "$COPY"
sqlite3 'D:/agent-guild-data/guild.db' ".backup '$COPY/guild.db'"   # アプリを開いたままでも取れる
cp 'D:/agent-guild-data/guild-data.json' "$COPY/"
GUILD_DATA_DIR="$COPY" npm run app
```

写しにはエージェントの作業場所（`agents/`）は入らないので、写しの中で新しく作られます。写しで話しかけると、本物のバックエンド（Claude など）が動きます。
