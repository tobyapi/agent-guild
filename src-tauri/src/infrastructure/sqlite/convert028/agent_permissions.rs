//! 版 9 以前の先頭タグから当時の許可を確定し、廃止された役割だけを置き換える。

use super::super::{codec::to_json, schema};
use guild_domain::agent::{name_key, Permissions};
use rusqlite::{params, Connection};

const REFERENCE: Permissions = Permissions {
    web_search: false,
    web_fetch: false,
    read_files: true,
    read_anywhere: false,
    write_files: false,
    write_anywhere: false,
    run_commands: false,
    skills: true,
};
const WORKSPACE: Permissions = Permissions { write_files: true, run_commands: true, ..REFERENCE };
const IDEATOR: Permissions = Permissions { web_search: true, web_fetch: true, ..WORKSPACE };
const WORKER: Permissions = Permissions { write_anywhere: true, ..IDEATOR };
const REVIEW: Permissions = Permissions { read_anywhere: true, ..WORKSPACE };

pub(super) fn upgrade(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(schema::UPGRADE_V10)?;
    let mut select = conn.prepare(
        "SELECT agents.id, agent_tags.label FROM agents LEFT JOIN agent_tags ON agent_id = agents.id AND position = 0",
    )?;
    let mut save = conn.prepare("UPDATE agents SET permissions_json = ?2, legacy_permissions = 1 WHERE id = ?1")?;
    let mut retag = conn.prepare("UPDATE agent_tags SET label = ?2 WHERE agent_id = ?1 AND position = 0")?;
    let mut rows = select.query([])?;
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let head: Option<String> = row.get(1)?;
        let (permissions, replacement) = legacy_permissions(head.as_deref());
        save.execute(params![id, to_json(&permissions)?])?;
        if let Some(tag) = replacement {
            retag.execute(params![id, tag])?;
        }
    }
    conn.pragma_update(None, "user_version", schema::VERSION)
}

fn legacy_permissions(head: Option<&str>) -> (Permissions, Option<&'static str>) {
    let Some(head) = head else { return (REFERENCE, None) };
    let head = name_key(head.trim());
    for (old, replacement) in [
        ("箱庭作業者", "作業者"),
        ("SandboxedWorker", "Worker"),
        ("沙箱执行者", "执行者"),
        ("沙箱執行者", "執行者"),
        ("샌드박스작업자", "작업자"),
    ] {
        if name_key(old) == head {
            return (WORKSPACE, Some(replacement));
        }
    }
    let groups: &[(&[&str], Permissions)] = &[
        (&["作業者", "Worker", "执行者", "執行者", "작업자"], WORKER),
        (&["発案者", "Ideator", "创意者", "發想者", "아이디어담당", "発想役"], IDEATOR),
        (&["専門家", "Expert", "专家", "專家", "전문가", "マネージャー", "Manager", "经理", "經理", "매니저"], REVIEW),
    ];
    let grants = groups.iter().find(|(tags, _)| tags.iter().any(|tag| name_key(tag) == head));
    (grants.map_or(REFERENCE, |(_, permissions)| *permissions), None)
}
