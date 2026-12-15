-- agent の削除と channel 限定の記憶は連動。global は出典のチャンネルを消しても残す。
CREATE TABLE memory_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('core','episode')),
  importance INTEGER NOT NULL CHECK(importance BETWEEN 1 AND 5),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 300),
  created_at INTEGER NOT NULL,
  source_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  op_index INTEGER NOT NULL CHECK(op_index BETWEEN 0 AND 7),
  line TEXT GENERATED ALWAYS AS (json_array(id,body) || char(10)) VIRTUAL,
  UNIQUE(source_message_id,op_index)
) STRICT;
CREATE INDEX memory_visible ON memory_cards(agent_id,kind,channel_id);
CREATE VIRTUAL TABLE memory_search USING fts5(body, tokenize='trigram');
CREATE TRIGGER memory_insert AFTER INSERT ON memory_cards WHEN new.kind='episode' BEGIN
  INSERT INTO memory_search(rowid,body) VALUES(new.id,new.body);
END;
CREATE TRIGGER memory_delete AFTER DELETE ON memory_cards WHEN old.kind='episode' BEGIN
  DELETE FROM memory_search WHERE rowid=old.id;
END;
CREATE TRIGGER memory_retire AFTER UPDATE OF deleted_at ON agents WHEN new.deleted_at IS NOT NULL BEGIN
  DELETE FROM memory_cards WHERE agent_id=new.id;
END;
