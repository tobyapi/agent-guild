//! チャンネルごとの役割（channel_roles 表、版14）の読み書き。
//! 段1 では役割を変える画面がないので、エージェントを保存するたびに全チャンネルの行を本人の既定にそろえる。

use std::collections::HashMap;

use guild_domain::agent::{Agent, UnmentionedPolicy};
use guild_domain::channel::ChannelRole;
use guild_domain::ids::{AgentId, ChannelId};
use rusqlite::{params, Connection, Row};

use super::codec::parsed_column;

const COLUMNS: &str = "r.agent_id, r.role, r.unmentioned, r.consultable, r.can_delegate, r.notify";

/// 1 チャンネルの役割の行（エージェントの作成順）
pub(super) fn read(conn: &Connection, channel: &ChannelId) -> rusqlite::Result<Vec<ChannelRole>> {
    let sql = format!(
        "SELECT {COLUMNS} FROM channel_roles r JOIN agents a ON a.id = r.agent_id WHERE r.channel_id = ?1 ORDER BY a.created_at, a.rowid"
    );
    conn.prepare(&sql)?.query_map([channel.as_str()], read_role)?.collect()
}

/// 全チャンネルの役割の行（チャンネル ID ごと）
pub(super) fn read_all(conn: &Connection) -> rusqlite::Result<HashMap<String, Vec<ChannelRole>>> {
    let sql = format!(
        "SELECT r.channel_id, {COLUMNS} FROM channel_roles r JOIN agents a ON a.id = r.agent_id ORDER BY a.created_at, a.rowid"
    );
    let mut stmt = conn.prepare(&sql)?;
    let mut rows = stmt.query([])?;
    let mut by_channel: HashMap<String, Vec<ChannelRole>> = HashMap::new();
    while let Some(row) = rows.next()? {
        let channel: String = row.get(0)?;
        let role = ChannelRole {
            agent_id: AgentId::new(row.get::<_, String>(1)?),
            role: row.get(2)?,
            unmentioned: parsed_column(row, 3, UnmentionedPolicy::parse)?,
            consultable: row.get(4)?,
            can_delegate: row.get(5)?,
            notify: row.get(6)?,
        };
        by_channel.entry(channel).or_default().push(role);
    }
    Ok(by_channel)
}

fn read_role(row: &Row<'_>) -> rusqlite::Result<ChannelRole> {
    Ok(ChannelRole {
        agent_id: AgentId::new(row.get::<_, String>(0)?),
        role: row.get(1)?,
        unmentioned: parsed_column(row, 2, UnmentionedPolicy::parse)?,
        consultable: row.get(3)?,
        can_delegate: row.get(4)?,
        notify: row.get(5)?,
    })
}

/// 行を書く（同じチャンネル・エージェントの行があれば置き換える）
pub(super) fn write(conn: &Connection, channel: &ChannelId, role: &ChannelRole) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO channel_roles (channel_id, agent_id, role, unmentioned, consultable, can_delegate, notify)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(channel_id, agent_id) DO UPDATE SET role = excluded.role, unmentioned = excluded.unmentioned,
           consultable = excluded.consultable, can_delegate = excluded.can_delegate, notify = excluded.notify",
        params![
            channel.as_str(),
            role.agent_id.as_str(),
            role.role,
            role.unmentioned.as_str(),
            role.consultable,
            role.can_delegate,
            role.notify
        ],
    )?;
    Ok(())
}

/// エージェントの全チャンネルの行を、本人の既定にそろえる（作成・保存のとき）
pub(super) fn sync_agent(conn: &Connection, agent: &Agent) -> rusqlite::Result<()> {
    let role = agent.default_channel_role();
    let ids: Vec<String> =
        conn.prepare("SELECT id FROM channels")?.query_map([], |row| row.get(0))?.collect::<rusqlite::Result<_>>()?;
    for id in ids {
        write(conn, &ChannelId::new(id), &role)?;
    }
    Ok(())
}

/// 版14 への移行: 全チャンネル × 削除されていない全エージェントに、今の保存値をそのまま写す
pub(super) fn backfill(conn: &Connection) -> rusqlite::Result<()> {
    for agent in super::agents::list_all(conn)? {
        if agent.is_active() {
            sync_agent(conn, &agent)?;
        }
    }
    Ok(())
}
