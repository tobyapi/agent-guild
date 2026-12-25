//! チャンネルのリポジトリ。招待のしくみはなく、メンバーは読み出すたびに「人間＋削除されていない全エージェント（作成順）」で決める。
//! 古い channel_members 表は消さずに残すが、メンバーの判定には使わない。

use std::sync::Arc;

use guild_application::ports::ChannelRepository;
use guild_application::AppResult;
use guild_domain::author::MemberId;
use guild_domain::channel::{Channel, ChannelRole};
use guild_domain::ids::{AgentId, ChannelId};
use rusqlite::{params, Connection, OptionalExtension, Row};

use super::channel_roles;
use super::codec::storage;
use super::database::Database;

pub struct SqliteChannelRepository {
    db: Arc<Database>,
}

impl SqliteChannelRepository {
    pub fn new(db: Arc<Database>) -> Self {
        Self { db }
    }
}

impl ChannelRepository for SqliteChannelRepository {
    fn list(&self) -> AppResult<Vec<Channel>> {
        self.db
            .with(|conn| {
                let mut channels: Vec<Channel> = conn
                    .prepare("SELECT id, name, topic, created_at, is_lobby, history_after_seq, guard_old_roots, icon FROM channels ORDER BY created_at, rowid")?
                    .query_map([], read_channel)?
                    .collect::<rusqlite::Result<_>>()?;
                let members = open_members(conn)?;
                let mut roles = channel_roles::read_all(conn)?;
                for channel in &mut channels {
                    channel.member_ids.clone_from(&members);
                    channel.roles = roles.remove(channel.id.as_str()).unwrap_or_default();
                }
                Ok(channels)
            })
            .map_err(storage)
    }

    fn get(&self, id: &ChannelId) -> AppResult<Option<Channel>> {
        self.db
            .with(|conn| {
                let sql =
                    "SELECT id, name, topic, created_at, is_lobby, history_after_seq, guard_old_roots, icon FROM channels WHERE id = ?1";
                let Some(mut channel) = conn.query_row(sql, [id.as_str()], read_channel).optional()? else {
                    return Ok(None);
                };
                channel.member_ids = open_members(conn)?;
                channel.roles = channel_roles::read(conn, &channel.id)?;
                Ok(Some(channel))
            })
            .map_err(storage)
    }

    fn insert(&self, channel: &Channel) -> AppResult<()> {
        self.db
            .with(|conn| {
                let tx = conn.unchecked_transaction()?;
                insert_channel(&tx, channel)?;
                tx.commit()
            })
            .map_err(storage)
    }

    fn update(&self, channel: &Channel) -> AppResult<()> {
        self.db
            .with(|conn| {
                conn.execute(
                    "UPDATE channels SET name = ?2, topic = ?3, is_lobby = ?4, icon = ?5 WHERE id = ?1",
                    params![channel.id.as_str(), channel.name, channel.topic, channel.is_lobby, channel.icon],
                )
            })
            .map(|_| ())
            .map_err(storage)
    }

    /// メンバーと発言は外部キーの ON DELETE CASCADE で消える
    fn delete(&self, id: &ChannelId) -> AppResult<()> {
        self.db
            .with(|conn| conn.execute("DELETE FROM channels WHERE id = ?1", [id.as_str()]))
            .map(|_| ())
            .map_err(storage)
    }

    fn add_member(&self, id: &ChannelId, member: &MemberId) -> AppResult<()> {
        self.db.with(|conn| add(conn, id, member)).map_err(storage)
    }

    fn remove_member(&self, id: &ChannelId, member: &MemberId) -> AppResult<()> {
        self.db
            .with(|conn| {
                conn.execute(
                    "DELETE FROM channel_members WHERE channel_id = ?1 AND actor_id = ?2",
                    params![id.as_str(), member.as_str()],
                )
            })
            .map(|_| ())
            .map_err(storage)
    }

    fn remove_member_everywhere(&self, member: &MemberId) -> AppResult<()> {
        self.db
            .with(|conn| conn.execute("DELETE FROM channel_members WHERE actor_id = ?1", [member.as_str()]))
            .map(|_| ())
            .map_err(storage)
    }

    fn set_role(&self, id: &ChannelId, role: &ChannelRole) -> AppResult<()> {
        self.db.with(|conn| channel_roles::write(conn, id, role)).map_err(storage)
    }
}

pub(super) fn insert_channel(conn: &Connection, channel: &Channel) -> rusqlite::Result<()> {
    conn.execute(
                    "INSERT INTO channels (id, name, topic, created_at, is_lobby, history_after_seq, guard_old_roots, icon) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![channel.id.as_str(), channel.name, channel.topic, channel.created_at, channel.is_lobby, channel.history_after_seq, channel.guard_old_roots, channel.icon],
                )?;
    for member in &channel.member_ids {
        add(conn, &channel.id, member)?;
    }
    for role in &channel.roles {
        channel_roles::write(conn, &channel.id, role)?;
    }
    Ok(())
}

/// 参加済みなら何もしない
fn add(conn: &Connection, id: &ChannelId, member: &MemberId) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO channel_members (channel_id,actor_id,position) SELECT ?1,?2,coalesce(max(position)+1,0) FROM channel_members WHERE channel_id=?1 ON CONFLICT(channel_id,actor_id) DO NOTHING",
        params![id.as_str(), member.as_str()],
    )?;
    Ok(())
}

/// 全チャンネル共通のメンバー: 人間と、削除されていない全エージェント（作成順）
fn open_members(conn: &Connection) -> rusqlite::Result<Vec<MemberId>> {
    let mut members = vec![MemberId::Human];
    let mut agents = conn.prepare("SELECT id FROM agents WHERE deleted_at IS NULL ORDER BY created_at, rowid")?;
    for id in agents.query_map([], |row| row.get::<_, String>(0))? {
        members.push(MemberId::Agent(AgentId::new(id?)));
    }
    Ok(members)
}

fn read_channel(row: &Row<'_>) -> rusqlite::Result<Channel> {
    Ok(Channel {
        history_after_seq: row.get::<_, Option<i64>>(5)?.unwrap_or(0),
        guard_old_roots: row.get(6)?,
        id: ChannelId::new(row.get::<_, String>(0)?),
        name: row.get(1)?,
        topic: row.get(2)?,
        icon: row.get(7)?,
        member_ids: Vec::new(),
        roles: Vec::new(),
        created_at: row.get(3)?,
        is_lobby: row.get(4)?,
    })
}
