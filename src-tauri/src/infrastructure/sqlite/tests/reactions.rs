use super::channels_messages::{add_root, lobby, member_database};
use super::temp_dir;
use crate::infrastructure::sqlite::{schema, Database, SqliteChannelRepository, SqliteMessageRepository};
use guild_application::ports::{ChannelRepository, MessageRepository};
use guild_domain::ids::{AgentId, MessageId};
use rusqlite::Connection;

#[test]
fn upsert_cascade_and_missing_target() {
    let db = member_database();
    SqliteChannelRepository::new(db.clone()).insert(&lobby()).unwrap();
    add_root(&db);
    let repo = SqliteMessageRepository::new(db.clone());
    let id = MessageId::new("m0");
    let a = AgentId::new("a");
    repo.react(&id, &a, "👀", Some("見た")).unwrap();
    repo.react(&id, &a, "👍", None).unwrap();
    repo.react(&id, &AgentId::new("b"), "✨", Some("確認")).unwrap();
    let count =
        || db.with(|c| c.query_row("SELECT count(*) FROM message_reactions", [], |r| r.get::<_, i64>(0))).unwrap();
    assert_eq!(count(), 2);
    db.with(|c| {
        c.query_row(
            "SELECT 1 FROM message_reactions WHERE actor_id='a' AND emoji='👍' AND note IS NULL",
            [],
            |_| Ok(()),
        )?;
        c.query_row("SELECT 1 FROM message_reactions WHERE actor_id='b' AND note='確認'", [], |_| Ok(()))?;
        c.execute("DELETE FROM messages WHERE id='m0'", [])
    })
    .unwrap();
    assert_eq!(count(), 0);
    repo.react(&id, &a, "👀", None).unwrap();
    assert_eq!(count(), 0);
}

#[test]
fn v10_upgrades_once_and_keeps_messages() {
    let dir = temp_dir("reactions");
    let path = dir.join("guild.db");
    {
        let conn = Connection::open(&path).unwrap();
        schema::create_v9(&conn).unwrap();
        conn.execute_batch(schema::UPGRADE_V10).unwrap();
        conn.execute_batch(
            "PRAGMA user_version=10;
            INSERT INTO channels VALUES ('c1','ロビー','','',1,1,NULL,0);
            INSERT INTO messages (id,channel_id,author_id,content,kind,root_id,depth,created_at)
            VALUES ('m0','c1','me','質問','chat','m0',0,1);",
        )
        .unwrap();
        assert_eq!(schema::structure(&conn).unwrap(), schema::STRUCTURE_V10);
    }
    for _ in 0..2 {
        let db = Database::open(&path).unwrap();
        db.with(|c| {
            assert_eq!(schema::structure(c)?, schema::STRUCTURE);
            assert_eq!(c.pragma_query_value(None, "user_version", |r| r.get::<_, i64>(0))?, schema::VERSION);
            c.query_row("SELECT 1 FROM messages WHERE id='m0' AND content='質問'", [], |_| Ok(()))
        })
        .unwrap();
    }
    std::fs::remove_dir_all(dir).unwrap();
}
