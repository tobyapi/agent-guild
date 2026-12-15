CREATE TABLE message_reactions (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES actors(id) CHECK (actor_id NOT IN ('me','system')),
  emoji TEXT NOT NULL,
  note TEXT,
  PRIMARY KEY (message_id,actor_id)
);
