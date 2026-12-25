-- 版 13 → 14: チャンネルごとの役割（channel_roles）。中身は Rust の channel_roles::backfill が埋める。
-- 行がないエージェントは、そのチャンネルでは本人の既定（agents 表の値）でふるまう。
-- agents の unmentioned・consultable・can_delegate 列は「新しいチャンネルでの既定」として残す。
CREATE TABLE channel_roles (
  channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
  agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
  role TEXT,
  unmentioned TEXT NOT NULL CHECK(unmentioned IN ('lead','answer','fallback','ignore')),
  consultable INTEGER NOT NULL CHECK(consultable IN (0,1)),
  can_delegate INTEGER NOT NULL CHECK(can_delegate IN (0,1)),
  notify INTEGER NOT NULL CHECK(notify IN (0,1)),
  PRIMARY KEY(channel_id, agent_id)
) STRICT;
CREATE INDEX channel_roles_agent ON channel_roles(agent_id);
