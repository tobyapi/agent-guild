use super::{saved_agent, temp_dir};
use crate::infrastructure::sqlite::{schema, Database, OpenError, SqliteAgentRepository, SqliteMessageRepository};
use guild_application::ports::{AgentRepository, MessageRepository};
use guild_domain::ids::ChannelId;
use rusqlite::Connection;
use std::{fs, sync::Arc};

fn v10(path: &std::path::Path) -> Connection {
    let db = Connection::open(path).unwrap();
    schema::create_v9(&db).unwrap();
    db.execute_batch(schema::UPGRADE_V10).unwrap();
    db.pragma_update(None, "user_version", 10).unwrap();
    db.execute_batch("INSERT INTO channels VALUES('a','A','','',1,0,NULL,0)").unwrap();
    db
}

#[test]
fn v10_upgrades_once_and_fts_survives_export_and_reopen() {
    let dir = temp_dir("memory-upgrade");
    let path = dir.join("guild.db");
    drop(v10(&path));
    let db = Arc::new(Database::open(&path).unwrap());
    let owner = saved_agent(&db, "a", "ハル", 1).id;
    db.with(|c| {
        assert_eq!(schema::structure(c)?, schema::STRUCTURE);
        c.execute_batch(
            "INSERT INTO memory_cards(agent_id,channel_id,kind,importance,body,created_at,op_index)
                         VALUES('a','a','episode',5,'保存試験の記憶',1,0),('a',NULL,'core',5,'全体の記憶',1,1)",
        )
    })
    .unwrap();
    db.export_to(&dir.join("copy.db")).unwrap();
    drop(db);
    for name in ["guild.db", "copy.db"] {
        let db = Arc::new(Database::open(&dir.join(name)).unwrap());
        let repo = SqliteMessageRepository::new(db.clone());
        let recall = repo.recall(&owner, &ChannelId::new("a"), "保存試験", 2).unwrap();
        assert!(recall.episodes.contains("保存試験") && recall.core.contains("全体の記憶"));
        db.with(|c| c.execute("DELETE FROM channels WHERE id='a'", [])).unwrap();
        assert_eq!(count(&db), 0);
        assert!(repo.generated_memory(&owner).unwrap().contains("全体の記憶"));
        SqliteAgentRepository::new(db.clone()).mark_deleted(&owner, 3).unwrap();
        assert!(repo.generated_memory(&owner).unwrap().is_empty());
    }
    fs::remove_dir_all(dir).unwrap();
}

fn count(db: &Database) -> i64 {
    db.with(|c| {
        c.query_row("SELECT count(*) FROM memory_search WHERE memory_search MATCH '保存試験'", [], |r| r.get(0))
    })
    .unwrap()
}

#[test]
fn refuses_wrong_v10_shape_and_unidentified_v11_without_changing_data() {
    let dir = temp_dir("memory-refuse");
    let path = dir.join("guild.db");
    let db = v10(&path);
    db.execute_batch("CREATE TABLE extra(x)").unwrap();
    drop(db);
    for version in [10, 11] {
        Connection::open(&path).unwrap().pragma_update(None, "user_version", version).unwrap();
        let original = fs::read(&path).unwrap();
        assert!(matches!(Database::open(&path), Err(OpenError::Corrupt(_))));
        assert_eq!(fs::read(&path).unwrap(), original);
    }
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn v11_keeps_reactions_while_adding_memory() {
    let dir = temp_dir("memory-v11");
    let path = dir.join("guild.db");
    let db = v10(&path);
    schema::upgrade_v11(&db).unwrap();
    let agent =
        guild_domain::agent::Agent::new(guild_domain::ids::AgentId::new("worker-a"), super::input("worker", "ハル"), 1);
    super::super::agents::insert_agent(&db, &agent).unwrap();
    db.execute_batch(
        "INSERT INTO messages(id,channel_id,author_id,content,kind,root_id,depth,created_at)
                     VALUES('m','a','me','質問','chat','m',0,1);
                     INSERT INTO message_reactions VALUES('m','worker-a','👀',NULL);",
    )
    .unwrap();
    assert_eq!(schema::structure(&db).unwrap(), schema::STRUCTURE_V11);
    drop(db);
    let reopened = Database::open(&path).unwrap();
    reopened
        .with(|db| {
            assert_eq!(schema::structure(db)?, schema::STRUCTURE);
            assert_eq!(db.pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))?, 12);
            db.query_row(
                "SELECT 1 FROM message_reactions WHERE emoji='👀' AND message_id='m' AND actor_id='worker-a'",
                [],
                |_| Ok(()),
            )
        })
        .unwrap();
    drop(reopened);
    fs::remove_dir_all(dir).unwrap();
}
