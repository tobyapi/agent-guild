//! 版14 の移行を本番の道（Database::open → 版上げの1トランザクション）で通す: 行の数と、失敗したときに版13 のまま残ること。

use std::{fs, sync::Arc};

use guild_application::ports::{AgentRepository, ChannelRepository};
use guild_domain::agent::{Agent, UnmentionedPolicy};
use guild_domain::ids::{AgentId, ChannelId};
use rusqlite::Connection;

use super::channel_roles::{count, fill_version_13};
use super::{input, temp_dir};
use crate::infrastructure::sqlite::{
    agents, channel_roles::fail_point, schema, Database, SqliteAgentRepository, SqliteChannelRepository,
};

fn table_exists(conn: &Connection, name: &str) -> bool {
    conn.query_row("SELECT count(*) FROM sqlite_schema WHERE type='table' AND name=?1", [name], |r| r.get::<_, i64>(0))
        .unwrap()
        > 0
}

#[test]
fn opening_a_version_13_file_writes_one_row_per_channel_and_active_agent() {
    let dir = temp_dir("roles-v13");
    let path = dir.join("guild.db");
    let conn = Connection::open(&path).unwrap();
    fill_version_13(&conn);
    assert_eq!(schema::structure(&conn).unwrap(), schema::STRUCTURE_V13);
    drop(conn);

    let db = Database::open(&path).unwrap();
    db.with(|c| {
        assert_eq!(count(c, "PRAGMA user_version"), schema::VERSION);
        assert_eq!(schema::structure(c)?, schema::STRUCTURE);
        assert_eq!(count(c, "SELECT count(*) FROM channel_roles"), 6, "2 チャンネル × 削除されていない 3 人");
        assert_eq!(count(c, "SELECT count(*) FROM channel_roles WHERE agent_id='gone'"), 0);
        assert_eq!(count(c, "SELECT count(*) FROM agents"), 4, "削除済みも agents には残る");
        Ok(())
    })
    .unwrap();
    drop(db);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_failure_while_copying_leaves_the_file_at_version_13_without_the_table() {
    let dir = temp_dir("roles-v13-fail");
    let path = dir.join("guild.db");
    let conn = Connection::open(&path).unwrap();
    fill_version_13(&conn);
    drop(conn);

    fail_point::arm(1);
    assert!(Database::open(&path).is_err(), "1行写したところで失敗させる");
    let conn = Connection::open(&path).unwrap();
    assert_eq!(count(&conn, "PRAGMA user_version"), 13, "版13 のまま");
    assert!(!table_exists(&conn, "channel_roles"), "新しい表は残らない");
    assert_eq!(schema::structure(&conn).unwrap(), schema::STRUCTURE_V13);
    assert_eq!(count(&conn, "SELECT count(*) FROM agents"), 4);
    drop(conn);

    // 次に開けば、そのまま上がる
    let db = Database::open(&path).unwrap();
    let rows = db.with(|c| Ok(count(c, "SELECT count(*) FROM channel_roles"))).unwrap();
    assert_eq!(rows, 6);
    drop(db);
    fs::remove_dir_all(dir).unwrap();
}

/// docs/channel-roles-rollback.md の戻し方: この1つの処理で版13 の形（main のアプリが開ける形）に戻る。
#[test]
fn the_rollback_sql_in_the_docs_restores_the_version_13_structure() {
    let dir = temp_dir("roles-rollback");
    let path = dir.join("guild.db");
    let conn = Connection::open(&path).unwrap();
    fill_version_13(&conn);
    drop(conn);
    drop(Database::open(&path).unwrap());

    let conn = Connection::open(&path).unwrap();
    assert_eq!(count(&conn, "PRAGMA user_version"), 14);
    conn.execute_batch("BEGIN; DROP TABLE channel_roles; PRAGMA user_version = 13; COMMIT;").unwrap();
    assert_eq!(count(&conn, "PRAGMA user_version"), 13);
    assert_eq!(schema::structure(&conn).unwrap(), schema::STRUCTURE_V13, "版13 の形と同じ");
    assert_eq!(count(&conn, "SELECT count(*) FROM agents"), 4, "agents は残る");
    drop(conn);
    fs::remove_dir_all(dir).unwrap();
}

/// 1.0.34 までの名前のタグの人: 専門家はレビュアーの行、発案者（いまは無い役割）は役割なしの行になり、本人の値は変わらない。
#[test]
fn former_role_names_upgrade_to_the_reviewer_or_to_no_role() {
    let dir = temp_dir("roles-former-names");
    let path = dir.join("guild.db");
    let conn = Connection::open(&path).unwrap();
    fill_version_13(&conn);
    let former = |id: &str, tag: &str| {
        let mut agent = Agent::new(AgentId::new(id), input("expert", id), 5);
        agent.tags = vec![tag.to_owned()];
        agent.permissions.web_search = true;
        agents::insert_agent(&conn, &agent).unwrap();
        agent
    };
    let saved = [
        (former("idea", "発案者"), None),
        (former("idea-en", "Ideator"), None),
        (former("critic", "専門家"), Some("role-expert")),
        (former("critic-en", "Expert"), Some("role-expert")),
    ];
    drop(conn);

    let db = Arc::new(Database::open(&path).unwrap());
    let (agents, channels) = (SqliteAgentRepository::new(db.clone()), SqliteChannelRepository::new(db.clone()));
    let room = channels.get(&ChannelId::new("c1")).unwrap().unwrap();
    for (before, role) in &saved {
        let agent = agents.get(&before.id).unwrap().unwrap();
        assert_eq!((&agent.tags, agent.permissions), (&before.tags, before.permissions));
        assert_eq!(room.role_of(&agent.id).unwrap().role.as_deref(), *role, "{}", agent.id.as_str());
        assert_eq!(agent.behavior_in(&room).consultable, role.is_some());
    }

    // 1.0.34 までに版14 で保存した role-ideator の行は、そのまま読めて役割なしとして動く
    let mark = "UPDATE channel_roles SET role='role-ideator', unmentioned='lead', consultable=1 WHERE agent_id='idea'";
    db.with(|c| c.execute(mark, [])).unwrap();
    drop((agents, channels, db));
    let db = Arc::new(Database::open(&path).unwrap());
    let room = SqliteChannelRepository::new(db.clone()).get(&ChannelId::new("c1")).unwrap().unwrap();
    let idea = SqliteAgentRepository::new(db.clone()).get(&AgentId::new("idea")).unwrap().unwrap();
    let behavior = idea.behavior_in(&room);
    assert_eq!((behavior.unmentioned, behavior.consultable), (UnmentionedPolicy::Ignore, false));
    assert_eq!(behavior.permissions, saved[0].0.permissions, "権限は変わらない");
    let left = "SELECT count(*) FROM channel_roles WHERE agent_id='idea' AND role='role-ideator'";
    assert_eq!(db.with(|c| Ok(count(c, left))).unwrap(), 2, "行は書き換えない");
    drop(db);
    fs::remove_dir_all(dir).unwrap();
}
