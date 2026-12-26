//! チャンネルごとの役割（channel_roles 表、版14）の読み書き。
//! 削除済みのエージェントの行は持たない（読まない・書かない・削除のときに消す）。

use std::collections::HashMap;

use guild_domain::agent::{role_can_notify, role_template, Agent, UnmentionedPolicy};
use guild_domain::channel::ChannelRole;
use guild_domain::ids::{AgentId, ChannelId};
use rusqlite::{params, Connection, Row};

use super::codec::parsed_column;

const COLUMNS: &str = "r.agent_id, r.role, r.unmentioned, r.consultable, r.can_delegate, r.notify";

/// 1 チャンネルの役割の行（エージェントの作成順）
pub(super) fn read(conn: &Connection, channel: &ChannelId) -> rusqlite::Result<Vec<ChannelRole>> {
    let sql = format!(
        "SELECT {COLUMNS} FROM channel_roles r JOIN agents a ON a.id = r.agent_id
         WHERE r.channel_id = ?1 AND a.deleted_at IS NULL ORDER BY a.created_at, a.rowid"
    );
    conn.prepare(&sql)?.query_map([channel.as_str()], read_role)?.collect()
}

/// 全チャンネルの役割の行（チャンネル ID ごと）
pub(super) fn read_all(conn: &Connection) -> rusqlite::Result<HashMap<String, Vec<ChannelRole>>> {
    let sql = format!(
        "SELECT r.channel_id, {COLUMNS} FROM channel_roles r JOIN agents a ON a.id = r.agent_id
         WHERE a.deleted_at IS NULL ORDER BY a.created_at, a.rowid"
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

/// エージェントの全チャンネルに、先頭タグの役割の既定の行を入れる（作成のときだけ。保存では書かず、チャンネルごとの役割を残す）。削除済みの人には書かない
pub(super) fn sync_agent(conn: &Connection, agent: &Agent) -> rusqlite::Result<()> {
    if !agent.is_active() {
        return Ok(());
    }
    let role = agent.new_channel_role();
    for id in channel_ids(conn)? {
        write(conn, &ChannelId::new(id), &role)?;
    }
    Ok(())
}

/// エージェントを削除するとき、その人の行を全チャンネルから消す
pub(super) fn forget_agent(conn: &Connection, agent: &AgentId) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM channel_roles WHERE agent_id = ?1", [agent.as_str()]).map(|_| ())
}

fn channel_ids(conn: &Connection) -> rusqlite::Result<Vec<String>> {
    conn.prepare("SELECT id FROM channels")?.query_map([], |row| row.get(0))?.collect()
}

/// 版14 の移行で写す1人分（agents 表から要る列だけ）
struct Saved {
    id: String,
    unmentioned: String,
    consultable: bool,
    can_delegate: bool,
    head_tag: Option<String>,
}

/// 版14 への移行: 全チャンネル × 削除されていない全エージェントに、今の保存値をそのまま写す。
/// 今のリポジトリのコード（agents の COLUMNS や JSON 列の解読）には頼らず、要る列だけを自分で読む。
/// 役割の名前は「role-」＋先頭タグの役割表の ID。役割と通知は、移行を走らせるアプリの役割表で決める
/// （写したスイッチは控えで、動きは役割の既定で決まる。Agent::behavior_in）
pub(super) fn backfill(conn: &Connection) -> rusqlite::Result<()> {
    let saved: Vec<Saved> = conn
        .prepare(
            "SELECT a.id, a.unmentioned, a.consultable, a.can_delegate,
               (SELECT t.label FROM agent_tags t WHERE t.agent_id = a.id AND t.position = 0)
             FROM agents a WHERE a.deleted_at IS NULL ORDER BY a.created_at, a.rowid",
        )?
        .query_map([], |row| {
            Ok(Saved {
                id: row.get(0)?,
                unmentioned: row.get(1)?,
                consultable: row.get(2)?,
                can_delegate: row.get(3)?,
                head_tag: row.get(4)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    let channels = channel_ids(conn)?;
    let mut insert = conn.prepare(
        "INSERT INTO channel_roles (channel_id, agent_id, role, unmentioned, consultable, can_delegate, notify)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    )?;
    for agent in &saved {
        let head: Vec<String> = agent.head_tag.iter().cloned().collect();
        let role = role_template(&head).map(|template| format!("role-{}", template.id));
        let notify = role_can_notify(&head);
        for channel in &channels {
            #[cfg(test)]
            fail_point::check()?;
            insert.execute(params![
                channel,
                agent.id,
                role,
                agent.unmentioned,
                agent.consultable,
                agent.can_delegate,
                notify
            ])?;
        }
    }
    Ok(())
}

/// 試験用: 移行の途中（1行写したあと）で失敗させる
#[cfg(test)]
pub(super) mod fail_point {
    use std::cell::Cell;

    thread_local!(static ARMED: Cell<Option<usize>> = const { Cell::new(None) });

    /// n 行写したあとで失敗させる（同じスレッドの次の移行だけ）
    pub(crate) fn arm(after_rows: usize) {
        ARMED.with(|armed| armed.set(Some(after_rows)));
    }

    pub(super) fn check() -> rusqlite::Result<()> {
        ARMED.with(|armed| match armed.get() {
            Some(0) => {
                armed.set(None);
                Err(rusqlite::Error::InvalidQuery)
            }
            Some(left) => {
                armed.set(Some(left - 1));
                Ok(())
            }
            None => Ok(()),
        })
    }
}
