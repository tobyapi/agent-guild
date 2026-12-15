# 返答と末尾ブロックの契約（テーマ⑤・⑥）

入口は `guild_domain::conversation::reply::parse_output(raw, agent_name) -> ParsedReply<'_>`。
最終返答・途中投稿・スキル観測区間の確定で共用する。

1. 本文 → tasks → memory-ops → notify → skill-usage の順。各ブロックは省略可。
   最上位のフェンスを走査し、末尾から分離する。引用・外側のコードフェンスの例は実行しない。
   tasks は表示に残す。既存の「最初の tasks」「後続の文章可」「未閉鎖は末尾まで」を維持する。
2. `reply` が `Post(String)` のときだけ `tasks`、`memory_ops`、`notify` を渡す。
   相槌は名前と空白を除いた全体が単独の有効な記号のときに限る。末尾に有効な skill-usage は付けられる。
   相槌に tasks・memory-ops・notify を混ぜた場合は `Pass` とし、反応も操作も残さない。
   旧 `[PASS]` と memory-ops も併用不可。`declared` は投稿にだけ記録する。
3. 権限は切り出しと種別判定の後に確認する。割り振りは `plan_tasks` にフェンス内の行を渡す。
   通知しない権限の場合と途中投稿では `retain_notify()` で通知ブロックを表示に戻す。途中投稿では操作しない。

## ⑥の接続点

`commit_reply` の `Post` 分岐で `parsed.memory_ops: Option<&str>` を受け取る。
左端のバッククォート 3 個と `memory-ops` で開き、左端のバッククォート 3 個で閉じる。
値はフェンスを除く未解釈の本文（最終改行、CRLF を含み得る）。空・不正 JSON も⑥で判定する。
重複・逆順・閉じ忘れは操作に渡さない。⑤単独では記憶の検証・保存・失敗注記を行わない。
⑥では投稿前の権限確認と構文検証、投稿時の保存と失敗注記を担当する。
本文を再走査して記憶操作や割り振りを生成しない。

## 反応の確定

直近のきっかけの発言に実行者ごとに 1 件を保存する。対象なしなら保存を省く。
`subtask`・`report` のいずれかがあるか `mode == Task` なら `Ending::Passed`。
返却先には名前と絵文字の無回答注記を渡し、任意の note は渡さない。
それ以外は `Ending::Reacted`、振り分けなし。
