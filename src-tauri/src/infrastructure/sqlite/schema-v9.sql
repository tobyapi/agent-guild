-- AI Guild v9: conversation voice gains a fixed mode with an ordered list of styles.
-- Runs on top of schema-v1.sql (version 8). The agents table is rebuilt, so run it with foreign keys off
-- (upgrade) or while agents is still empty (new database). Every other table is unchanged.
-- The rowid breaks ties in the agent order, so it is kept.
CREATE TEMP TABLE agents_v8 AS SELECT rowid AS v8_rowid, * FROM main.agents;
DROP TABLE main.agents;
CREATE TABLE agents (
  id TEXT PRIMARY KEY NOT NULL CHECK (id NOT IN ('me', 'system')),
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  avatar TEXT NOT NULL,
  color TEXT NOT NULL,
  role_description TEXT NOT NULL,
  personality TEXT NOT NULL,
  tone TEXT NOT NULL,
  expertise TEXT NOT NULL,
  backend TEXT NOT NULL,
  model TEXT NOT NULL,
  backend_options_json TEXT NOT NULL CHECK (json_valid(backend_options_json) AND json_type(backend_options_json) = 'object'),
  unmentioned TEXT NOT NULL CHECK (unmentioned IN ('lead', 'answer', 'fallback', 'ignore')),
  consultable INTEGER NOT NULL CHECK (consultable IN (0,1)),
  can_delegate INTEGER NOT NULL CHECK (can_delegate IN (0,1)),
  autonomy_enabled INTEGER NOT NULL CHECK (autonomy_enabled IN (0,1)),
  autonomy_interval_min INTEGER NOT NULL CHECK (autonomy_interval_min >= 0),
  autonomy_channel_id TEXT,
  last_autonomous_at INTEGER,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER,
  frame_id TEXT,
  voice_mode TEXT NOT NULL CHECK (voice_mode IN ('off','auto','fixed')),
  voice_intensity TEXT NOT NULL CHECK (voice_intensity IN ('weak','medium','strong')),
  voice_styles_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(voice_styles_json)
    AND json_type(voice_styles_json) = 'array'
    AND (voice_mode = 'fixed') = (json_array_length(voice_styles_json) > 0))
);
INSERT INTO main.agents (rowid, id, name, name_key, avatar, color, role_description, personality, tone, expertise,
  backend, model, backend_options_json, unmentioned, consultable, can_delegate, autonomy_enabled,
  autonomy_interval_min, autonomy_channel_id, last_autonomous_at, created_at, deleted_at, frame_id, voice_mode,
  voice_intensity)
SELECT v8_rowid, id, name, name_key, avatar, color, role_description, personality, tone, expertise,
  backend, model, backend_options_json, unmentioned, consultable, can_delegate, autonomy_enabled,
  autonomy_interval_min, autonomy_channel_id, last_autonomous_at, created_at, deleted_at, frame_id, voice_mode,
  voice_intensity
FROM temp.agents_v8 ORDER BY v8_rowid;
DROP TABLE temp.agents_v8;
CREATE UNIQUE INDEX agents_active_name ON agents(name_key) WHERE deleted_at IS NULL;
