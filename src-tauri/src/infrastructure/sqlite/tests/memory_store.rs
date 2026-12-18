use super::{saved_agent, temp_dir};
use crate::infrastructure::sqlite::{schema, Database, OpenError, SqliteAgentRepository, SqliteMessageRepository};
use guild_application::ports::{AgentRepository, MessageRepository};
use guild_domain::ids::ChannelId;
use rusqlite::Connection;
use std::{fs, sync::Arc};

/// 版 9〜12 の列だけで書いたエージェント（いまの保存処理は新しい列も書くので、旧版の DB には使えない）
const LEGACY_AGENT: &str = "INSERT INTO agents(id,name,name_key,avatar,color,role_description,personality,tone,
    expertise,backend,model,backend_options_json,unmentioned,consultable,can_delegate,autonomy_enabled,
    autonomy_interval_min,created_at,voice_mode,voice_intensity)
  VALUES('worker-a','ハル','ハル','🙂','#cb9d2a','','','','','claude','','{}','answer',0,0,0,60,1,'off','weak');
  INSERT INTO actors(id,kind,agent_id) VALUES('worker-a','agent','worker-a')";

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
    db.execute_batch(LEGACY_AGENT).unwrap();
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
            assert_eq!(db.pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))?, schema::VERSION);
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

#[test]
fn v12_memory_survives_the_ledger_upgrade_with_ids_index_and_reactions() {
    let dir = temp_dir("memory-v12");
    let path = dir.join("guild.db");
    let db = v10(&path);
    schema::upgrade_v11(&db).unwrap();
    schema::upgrade_v12(&db).unwrap();
    db.execute_batch(LEGACY_AGENT).unwrap();
    db.execute_batch(
        "INSERT INTO messages(id,channel_id,author_id,content,kind,root_id,depth,created_at)
           VALUES('m','a','me','質問','chat','m',0,1);
         INSERT INTO message_reactions VALUES('m','worker-a','👀',NULL);
         INSERT INTO memory_cards(agent_id,channel_id,kind,importance,body,created_at,op_index)
           VALUES('worker-a','a','episode',4,'移行前の合意事項',1,0),('worker-a',NULL,'core',5,'さん付けで呼ぶ',1,1),
                 ('worker-a','a','episode',2,'消える予定のメモ',1,2);
         DELETE FROM memory_cards WHERE id=3;",
    )
    .unwrap();
    assert_eq!(schema::structure(&db).unwrap(), schema::STRUCTURE_V12);
    drop(db);
    let db = Arc::new(Database::open(&path).unwrap());
    let owner = guild_domain::ids::AgentId::new("worker-a");
    let recall = SqliteMessageRepository::new(db.clone()).recall(&owner, &ChannelId::new("a"), "合意事項", 2).unwrap();
    assert!(recall.episodes.contains("移行前の合意事項") && recall.core.contains("さん付け"));
    // これまでのエージェントは、文体をいつでも使う話し方のまま
    let kept = SqliteAgentRepository::new(db.clone()).get(&owner).unwrap().unwrap();
    assert_eq!(kept.persona.modulation, guild_domain::agent::Modulation::Always);
    assert_eq!(kept.autonomy_mode, guild_domain::autonomy::AutonomyMode::Activity);
    db.with(|c| {
        assert_eq!(schema::structure(c)?, schema::STRUCTURE);
        // 消した記憶の ID は使い回さない。人間のリアクションも保存できる
        c.execute_batch(
            "INSERT INTO memory_cards(agent_id,channel_id,kind,importance,body,created_at,op_index)
               VALUES('worker-a','a','board',3,'現在の目的',2,0);
             INSERT INTO message_reactions VALUES('m','me','👍',NULL);",
        )?;
        let (id, class): (i64, String) =
            c.query_row("SELECT id,class FROM memory_cards WHERE kind='board'", [], |r| Ok((r.get(0)?, r.get(1)?)))?;
        assert_eq!((id, class.as_str()), (4, "note"));
        c.query_row("SELECT count(*) FROM message_reactions WHERE message_id='m'", [], |r| r.get::<_, i64>(0))
    })
    .map(|reactions| assert_eq!(reactions, 2))
    .unwrap();
    drop(db);
    fs::remove_dir_all(dir).unwrap();
}
