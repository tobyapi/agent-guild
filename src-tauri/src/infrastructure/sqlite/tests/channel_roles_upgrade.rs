//! 版14 の移行を本番の道（Database::open → 版上げの1トランザクション）で通す: 行の数と、失敗したときに版13 のまま残ること。

use std::fs;

use rusqlite::Connection;

use super::channel_roles::{count, fill_version_13};
use super::temp_dir;
use crate::infrastructure::sqlite::{channel_roles::fail_point, schema, Database};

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
