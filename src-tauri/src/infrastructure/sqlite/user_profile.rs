//! 人間のプロフィールを user_profile の単一行に保存する。

use std::sync::Arc;

use guild_application::ports::ProfileRepository;
use guild_application::AppResult;
use guild_domain::profile::Profile;
use rusqlite::{params, OptionalExtension};

use super::codec::storage;
use super::database::Database;

pub struct SqliteProfileRepository {
    db: Arc<Database>,
}

impl SqliteProfileRepository {
    pub fn new(db: Arc<Database>) -> Self {
        Self { db }
    }
}

impl ProfileRepository for SqliteProfileRepository {
    /// まだ保存していなければ既定のプロフィール
    fn get(&self) -> AppResult<Profile> {
        let stored = self
            .db
            .with(|conn| {
                conn.query_row(
                    "SELECT name, avatar, color, coalesce(frame_id,'') FROM user_profile WHERE id = 1",
                    [],
                    |row| {
                        Ok(Profile { name: row.get(0)?, avatar: row.get(1)?, color: row.get(2)?, frame: row.get(3)? })
                    },
                )
                .optional()
            })
            .map_err(storage)?;
        Ok(stored.unwrap_or_default())
    }

    fn clear_frame(&self, frame_id: &str) -> AppResult<()> {
        let sql = "UPDATE user_profile SET frame_id=NULL WHERE frame_id=?1";
        self.db.with(|conn| conn.execute(sql, [frame_id])).map(|_| ()).map_err(storage)
    }

    fn set(&self, profile: &Profile) -> AppResult<()> {
        self.db
            .with(|conn| {
                conn.execute(
                    "INSERT INTO user_profile (id, name, avatar, color, frame_id) VALUES (1, ?1, ?2, ?3, nullif(?4,'')) \
                     ON CONFLICT (id) DO UPDATE SET name = excluded.name, avatar = excluded.avatar, \
                     color = excluded.color, frame_id = excluded.frame_id",
                    params![profile.name, profile.avatar, profile.color, profile.frame],
                )
            })
            .map(|_| ())
            .map_err(storage)
    }
}
