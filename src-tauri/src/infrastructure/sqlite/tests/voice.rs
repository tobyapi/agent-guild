use std::sync::Arc;

use guild_application::ports::AgentRepository;
use guild_domain::voice::{VoiceIntensity, VoiceSettings};
use rusqlite::Connection;

use super::{saved_agent, temp_dir};
use crate::infrastructure::sqlite::schema::{APPLICATION_ID, DDL, VERSION};
use crate::infrastructure::sqlite::{Database, OpenError, SqliteAgentRepository};

fn styles(ids: &[&str]) -> Vec<String> {
    ids.iter().map(|id| (*id).to_owned()).collect()
}

#[test]
fn voice_constraints_reject_unknown_modes_and_preserve_intensity() {
    let dir = temp_dir("voice-persistence");
    let path = dir.join("guild.db");
    let db = Arc::new(Database::open(&path).unwrap());
    let mut agent = saved_agent(&db, "voice-agent", "ミナ", 1);
    assert_eq!(agent.voice, VoiceSettings::default());
    agent.voice = VoiceSettings { mode: "045".to_owned(), intensity: VoiceIntensity::Medium, styles: vec![] };
    assert!(SqliteAgentRepository::new(db.clone()).update(&agent).is_err());
    agent.voice.mode = "auto".into();
    SqliteAgentRepository::new(db.clone()).update(&agent).unwrap();
    drop(db);
    let db = Arc::new(Database::open(&path).unwrap());
    let repository = SqliteAgentRepository::new(db.clone());
    assert_eq!(repository.get(&agent.id).unwrap().unwrap().voice.mode, "auto");
    assert_eq!(repository.get(&agent.id).unwrap().unwrap().voice.intensity, VoiceIntensity::Medium);
    agent.voice = VoiceSettings::default();
    repository.update(&agent).unwrap();
    assert_eq!(repository.list().unwrap()[0].voice.mode, "auto");
    drop((repository, db));
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn fixed_voice_keeps_the_chosen_styles_in_order_and_needs_at_least_one() {
    let dir = temp_dir("voice-fixed");
    let path = dir.join("guild.db");
    let db = Arc::new(Database::open(&path).unwrap());
    let repository = SqliteAgentRepository::new(db.clone());
    let mut agent = saved_agent(&db, "fixed-agent", "ミナ", 1);
    agent.voice = VoiceSettings { mode: "fixed".to_owned(), intensity: VoiceIntensity::Strong, styles: vec![] };
    assert!(repository.update(&agent).is_err(), "指定なのに文体が空なら DB でも拒否する");
    agent.voice.styles = styles(&["o24l", "mivg", "hs0y"]);
    repository.update(&agent).unwrap();
    let mut auto = agent.clone();
    auto.voice = VoiceSettings { mode: "auto".to_owned(), styles: styles(&["mivg"]), ..Default::default() };
    assert!(repository.update(&auto).is_err(), "自動で文体の並びを持つ行は作れない");
    drop((repository, db));
    let db = Arc::new(Database::open(&path).unwrap());
    let saved = SqliteAgentRepository::new(db.clone()).get(&agent.id).unwrap().unwrap();
    assert_eq!(saved.voice, agent.voice);
    drop(db);
    std::fs::remove_dir_all(dir).unwrap();
}

/// 1.0.15 までの版 8 の DB を、版 8 の DDL と生の SQL で作る
fn v8_database(path: &std::path::Path) -> Connection {
    let conn = Connection::open(path).unwrap();
    conn.execute_batch(DDL).unwrap();
    conn.pragma_update(None, "application_id", APPLICATION_ID).unwrap();
    conn.pragma_update(None, "user_version", 8).unwrap();
    let agent = "INSERT INTO agents (rowid,id,name,name_key,avatar,color,role_description,personality,tone,expertise,
        backend,model,backend_options_json,unmentioned,consultable,can_delegate,autonomy_enabled,autonomy_interval_min,
        created_at,voice_mode,voice_intensity)
        VALUES (?1,?2,?3,?3,'🌱','#cb9d2a','役割','性格','口調','',
        'claude','sonnet','{\"effort\":\"high\"}','lead',1,0,0,60,?4,?5,?6)";
    let rows = [
        (7, "b", "ハル", 1, "off", "strong"),
        (3, "a", "ミナ", 1, "auto", "medium"),
        (9, "c", "ソラ", 2, "auto", "weak"),
    ];
    for (rowid, id, name, created, mode, intensity) in rows {
        conn.execute(agent, rusqlite::params![rowid, id, name, created, mode, intensity]).unwrap();
        conn.execute("INSERT INTO actors (id,kind,agent_id) VALUES (?1,'agent',?1)", [id]).unwrap();
        conn.execute("INSERT INTO agent_tags VALUES (?1,0,'作業者'),(?1,1,'z')", [id]).unwrap();
        conn.execute("INSERT INTO skills VALUES (?1,?1,'note','説明','本文',1,'local',NULL,NULL)", [id]).unwrap();
    }
    conn
}

#[test]
fn a_version_8_database_is_upgraded_once_without_losing_agents() {
    let dir = temp_dir("voice-upgrade");
    let path = dir.join("guild.db");
    drop(v8_database(&path));
    let db = Arc::new(Database::open(&path).unwrap());
    let agents = SqliteAgentRepository::new(db.clone()).list().unwrap();
    let summary: Vec<_> = agents
        .iter()
        .map(|a| (a.id.as_str().to_owned(), a.name.clone(), a.voice.mode.clone(), a.voice.intensity, a.tags.clone()))
        .collect();
    let tags = vec!["作業者".to_owned(), "z".to_owned()];
    assert_eq!(
        summary,
        vec![
            ("a".to_owned(), "ミナ".to_owned(), "auto".to_owned(), VoiceIntensity::Medium, tags.clone()),
            ("b".to_owned(), "ハル".to_owned(), "off".to_owned(), VoiceIntensity::Strong, tags.clone()),
            ("c".to_owned(), "ソラ".to_owned(), "auto".to_owned(), VoiceIntensity::Weak, tags),
        ],
        "同じ作成時刻は rowid の順（移行前の順番）のまま"
    );
    assert!(agents.iter().all(|a| a.voice.styles.is_empty()));
    assert_eq!(agents[0].backend_options["effort"], "high");
    let mut fixed = agents[1].clone();
    fixed.voice = VoiceSettings { mode: "fixed".to_owned(), styles: styles(&["mivg", "em6k"]), ..fixed.voice };
    SqliteAgentRepository::new(db.clone()).update(&fixed).unwrap();
    drop(db);

    let conn = Connection::open(&path).unwrap();
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
    assert_eq!(version, VERSION);
    for sql in [
        "SELECT group_concat(rowid)='3,7,9' FROM (SELECT rowid FROM agents ORDER BY rowid)",
        "SELECT count(*)=3 FROM actors WHERE kind='agent'",
        "SELECT count(*)=6 FROM agent_tags",
        "SELECT count(*)=3 FROM skills",
        "SELECT voice_styles_json='[\"mivg\",\"em6k\"]' FROM agents WHERE id='b'",
    ] {
        assert!(conn.query_row(sql, [], |r| r.get::<_, bool>(0)).unwrap(), "{sql}");
    }
    drop(conn);
    let reopened = Arc::new(Database::open(&path).unwrap());
    assert_eq!(SqliteAgentRepository::new(reopened.clone()).get(&fixed.id).unwrap().unwrap().voice, fixed.voice);
    drop(reopened);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_version_8_database_with_an_unknown_shape_is_left_untouched() {
    let dir = temp_dir("voice-upgrade-unknown");
    let path = dir.join("guild.db");
    v8_database(&path).execute_batch("CREATE INDEX unexpected ON agents(color)").unwrap();
    let before = std::fs::read(&path).unwrap();
    assert!(matches!(Database::open(&path), Err(OpenError::Corrupt(_))));
    assert_eq!(std::fs::read(&path).unwrap(), before);
    std::fs::remove_dir_all(dir).unwrap();
}
