-- 版 12 → 13: 記憶の手帳（黒板・減衰の種別・想起の回数と時刻・氷室）、自発活動の種類と既読位置、4層ペルソナ、
-- 人間のリアクション、表情の差分。
-- 黒板（kind=board）はチャンネルの共有メモ。書いたのが人間なら agent_id は NULL。書いたメンバーを消しても残す。
DROP TRIGGER memory_retire;
CREATE TABLE memory_cards_next (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id TEXT REFERENCES agents(id) ON DELETE CASCADE,
  channel_id TEXT REFERENCES channels(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('core','episode','board')),
  class TEXT NOT NULL DEFAULT 'note' CHECK(class IN ('scratch','note','lesson')),
  importance INTEGER NOT NULL CHECK(importance BETWEEN 1 AND 5),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 300),
  created_at INTEGER NOT NULL,
  source_message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  op_index INTEGER NOT NULL CHECK(op_index BETWEEN 0 AND 7),
  recall_count INTEGER NOT NULL DEFAULT 0 CHECK(recall_count >= 0),
  last_recalled_at INTEGER,
  archived_at INTEGER,
  line TEXT GENERATED ALWAYS AS (json_array(id,body) || char(10)) VIRTUAL,
  UNIQUE(source_message_id,op_index),
  CHECK(kind <> 'board' OR channel_id IS NOT NULL),
  CHECK(kind = 'board' OR agent_id IS NOT NULL),
  CHECK(kind = 'episode' OR archived_at IS NULL)
) STRICT;
INSERT INTO memory_cards_next(id,agent_id,channel_id,kind,importance,body,created_at,source_message_id,op_index)
  SELECT id,agent_id,channel_id,kind,importance,body,created_at,source_message_id,op_index FROM memory_cards;
-- 消した記憶の ID を使い回さない（エージェントが古い ID を指しても別の記憶に当たらない）
DELETE FROM sqlite_sequence WHERE name='memory_cards_next';
INSERT INTO sqlite_sequence(name,seq) SELECT 'memory_cards_next',seq FROM sqlite_sequence WHERE name='memory_cards';
DROP TABLE memory_cards;
ALTER TABLE memory_cards_next RENAME TO memory_cards;
CREATE INDEX memory_visible ON memory_cards(agent_id,kind,channel_id);
CREATE INDEX memory_board ON memory_cards(channel_id,id) WHERE kind='board';
CREATE TRIGGER memory_insert AFTER INSERT ON memory_cards WHEN new.kind='episode' BEGIN
  INSERT INTO memory_search(rowid,body) VALUES(new.id,new.body);
END;
CREATE TRIGGER memory_delete AFTER DELETE ON memory_cards WHEN old.kind='episode' BEGIN
  DELETE FROM memory_search WHERE rowid=old.id;
END;
CREATE TRIGGER memory_edit AFTER UPDATE OF body,kind ON memory_cards BEGIN
  DELETE FROM memory_search WHERE rowid=old.id;
  INSERT INTO memory_search(rowid,body) SELECT new.id,new.body WHERE new.kind='episode';
END;
CREATE TRIGGER memory_retire AFTER UPDATE OF deleted_at ON agents WHEN new.deleted_at IS NOT NULL BEGIN
  DELETE FROM memory_cards WHERE agent_id=new.id AND kind<>'board';
END;

ALTER TABLE agents ADD COLUMN autonomy_mode TEXT NOT NULL DEFAULT 'activity'
  CHECK (autonomy_mode IN ('activity','consolidate'));
ALTER TABLE agents ADD COLUMN autonomy_seen_seq INTEGER NOT NULL DEFAULT 0;
ALTER TABLE agents ADD COLUMN persona_json TEXT NOT NULL DEFAULT '{}'
  CHECK (json_valid(persona_json) AND json_type(persona_json) = 'object');
-- これまでのエージェントは、選んだ文体をいつでも使う話し方のまま保つ（新しく作る分の既定は場面で切り替える）
UPDATE agents SET persona_json = '{"modulation":"always"}';

-- 人間（me）も同じリアクション札を返せる
CREATE TABLE message_reactions_next (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES actors(id) CHECK (actor_id <> 'system'),
  emoji TEXT NOT NULL,
  note TEXT,
  PRIMARY KEY (message_id,actor_id)
);
INSERT INTO message_reactions_next SELECT message_id,actor_id,emoji,note FROM message_reactions;
DROP TABLE message_reactions;
ALTER TABLE message_reactions_next RENAME TO message_reactions;

-- 表情の差分（通常の表情はアバターそのもの）
CREATE TABLE agent_expressions (
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  slot TEXT NOT NULL CHECK(slot IN ('thinking','joy','focus','confused','eureka')),
  image TEXT NOT NULL CHECK(image LIKE 'data:image/%'),
  PRIMARY KEY (agent_id,slot)
) STRICT;
