# チャンネルごとの役割（版14）を版13 に戻す

版14 は、データベースに `channel_roles` 表（チャンネルごとの役割）を1つ足すだけの版です。ほかの表の形は版13 と同じです。版14 のアプリで一度開いたデータは、版13 のアプリ（1.0.30 まで）では開けません。

戻し方は2つあります。

| 戻し方 | 版14 で増えたもの | 戻したあとの動き |
|---|---|---|
| A. 表を消して戻す（DROP） | 発言・エージェント・チャンネルなどは残る。役割だけ消える | agents 表の保存値で動く（下の「戻したあとの動き」） |
| B. 上げる前の写しへ戻す | 版14 で増えたものは全部消える | 版14 に上げる前と完全に同じ |

B は、版14 に上げる前に写しを取ってあるときだけ使えます。版13→14 の移行は写しを自動では作りません。

## 版14 に上げる前（はじめて版14 を起動する前）

版13 のままの写しを取っておきます。`.backup` はアプリを開いたままでも一貫した写しを1つのファイルに取るので、WAL を気にしなくて済みます。

```sh
DATA='D:/agent-guild-data'          # 自分のデータフォルダに置き換える
mkdir -p "$DATA/backups/v13-before-v14"
sqlite3 "$DATA/guild.db" ".backup '$DATA/backups/v13-before-v14/guild.db'"
sqlite3 "$DATA/backups/v13-before-v14/guild.db" "PRAGMA user_version; PRAGMA integrity_check;"   # 13 と ok が出ればよい
```

データフォルダは、設定の「データの保存場所」か、`%APPDATA%\com.agentguild.app\settings.json` の `dataDir` で分かります。

## A. 表を消して戻す

### 戻すと消えるもの

- 左のサイドバーで変えた、チャンネルごとの役割（ドラッグ・Alt+↑/↓ で変えたもの）。
- 「役割なし」にした設定（版14 では、名前を呼ばれたときだけ返事する）。
- 版14 で作ったチャンネル・エージェントに付いた役割の行。

### 残るもの

`channel_roles` 以外のすべて（メッセージ・エージェント・チャンネル・記憶・添付など）。版14 のアプリで増えたメッセージやエージェントも、版13 の形のまま残ります。

### 戻したあとの動き

戻したあとは、全チャンネルで、`agents` 表の3つのスイッチ（「名前なしで返事」「相談相手」「割り振り」）で動きます。通知は先頭タグで決まります。

3つのスイッチは、版14 では新しく作ったときに入ります（作成画面で選んだ役割の既定。役割を選ばずに作ると「名前なしで返事」がオン）。編集画面には役割の選択もタグ欄もないので、そのあとは変わりません。1.0.32 までの版14 では、編集画面で役割を選び直したときにも、その役割の既定に書き換わりました。

そのため、次の人は、戻すと名前なしの発言にも返事することがあります。

- 版14 で作った、先頭タグが役割表にない人（版14 では名前を呼ばれたときだけ返事していた）。
- 版14 で「役割なし」の人（保存したスイッチに戻る）。サイドバーで移した人のほか、版13 から上げたときに先頭タグが役割表になかった人も入る。版14 は行のスイッチの保存値を読まず、書き換えもしない。
- 1.0.32 までの編集画面で役割を選び直した人は、全チャンネルでその役割の既定で動きます。

戻したら、版13 の編集画面で、この人たちのスイッチを確かめてください。

### 手順（Windows・Git Bash の例）

1. アプリを終了し、タスクマネージャーに `agent-guild` が残っていないことを確かめる。データフォルダの `.lock` はアプリを閉じても消えないので、目印にはならない。
2. 写しを取る。

   ```sh
   DATA='D:/agent-guild-data'          # 自分のデータフォルダに置き換える
   mkdir -p "$DATA/backups/before-v13-rollback"
   sqlite3 "$DATA/guild.db" ".backup '$DATA/backups/before-v13-rollback/guild.db'"
   # sqlite3 が無ければ
   python -c "import sqlite3,sys; s=sqlite3.connect(sys.argv[1]); d=sqlite3.connect(sys.argv[2]); s.backup(d); d.close(); s.close()" "$DATA/guild.db" "$DATA/backups/before-v13-rollback/guild.db"
   ```

3. 版が14 であることを確かめる。`14` と出ればよい（ほかの数なら、ここで止める）。

   ```sh
   sqlite3 "$DATA/guild.db" "PRAGMA user_version;"
   ```

4. 表を消して版を13 に戻す。2文は1つの処理なので、途中で止まっても半端な状態は残らない（`sqlite3` が無ければ下の Python 版）。

   ```sh
   sqlite3 "$DATA/guild.db" "BEGIN; DROP TABLE channel_roles; PRAGMA user_version = 13; COMMIT;"
   # または（mode=rw なので、パスを間違えても空の guild.db を作らない）
   python -c "import sqlite3,sys; c=sqlite3.connect('file:'+sys.argv[1]+'?mode=rw', uri=True); c.executescript('BEGIN; DROP TABLE channel_roles; PRAGMA user_version = 13; COMMIT;'); c.close()" "$DATA/guild.db"
   ```

5. 確かめる。`13` と出ればよい。

   ```sh
   sqlite3 "$DATA/guild.db" "PRAGMA user_version;"
   ```

6. 版13 のアプリを起動し、上の「戻したあとの動き」の人のスイッチを編集画面で確かめる。

この SQL で版13 の形（アプリが開くときに照らすスキーマの指紋 `STRUCTURE_V13`）に戻ることは、試験 `the_rollback_sql_in_the_docs_restores_the_version_13_structure`（`src-tauri/src/infrastructure/sqlite/tests/channel_roles_upgrade.rs`）で確かめています。版14 のアプリでもう一度開くと、そのときの本人の保存値で全チャンネルに行を作り直します（サイドバーで変えた役割は戻りません）。

## B. 上げる前の写しへ戻す

1. アプリを終了し、タスクマネージャーに `agent-guild` が残っていないことを確かめる。
2. データフォルダの `guild.db-wal` と `guild.db-shm` を消す。残したまま `guild.db` だけ置き換えると、別の時点の WAL が当たって壊れることがある。
3. 今の `guild.db` を別の名前に退け、写しの `guild.db` を置く。

   ```sh
   DATA='D:/agent-guild-data'          # 自分のデータフォルダに置き換える
   rm -f "$DATA/guild.db-wal" "$DATA/guild.db-shm"
   mv "$DATA/guild.db" "$DATA/guild.db.v14"
   cp "$DATA/backups/v13-before-v14/guild.db" "$DATA/guild.db"
   sqlite3 "$DATA/guild.db" "PRAGMA user_version;"   # 13 と出ればよい
   ```

4. 版13 のアプリを起動する。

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
