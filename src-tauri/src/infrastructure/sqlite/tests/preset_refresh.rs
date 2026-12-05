mod styles;

use std::sync::Arc;

use guild_application::ports::AgentRepository;
use guild_domain::ids::AgentId;
use rusqlite::{params, Connection};
use serde::Deserialize;

use super::{saved_agent, temp_dir};
use crate::infrastructure::sqlite::{schema, Database, SqliteAgentRepository};

#[derive(Deserialize)]
struct Wording {
    id: String,
    language: String,
    original: String,
    replacement: String,
}

#[derive(Deserialize)]
struct Snapshot {
    personalities: Vec<Wording>,
    tones: Vec<Wording>,
}

fn snapshot() -> Snapshot {
    serde_json::from_str(include_str!("../persona-presets-refresh.json")).unwrap()
}

fn pair<'a>(options: &'a [Wording], id: &str, language: &str) -> &'a Wording {
    options.iter().find(|row| row.id == id && row.language == language).unwrap()
}

const LANGUAGES: [&str; 5] = ["ja", "en", "zh-Hans", "zh-Hant", "ko"];

#[test]
fn refresh_updates_both_columns_in_all_five_languages_and_can_be_retried() {
    let dir = temp_dir("persona-refresh");
    let path = dir.join("guild.db");
    let db = Arc::new(Database::open(&path).unwrap());
    let repo = SqliteAgentRepository::new(db.clone());
    let texts = snapshot();
    let mut expected = Vec::new();

    for language in LANGUAGES {
        let personality = pair(&texts.personalities, "efficient", language);
        let tone = pair(&texts.tones, "business", language);
        assert_ne!(personality.original, personality.replacement);
        assert_ne!(tone.original, tone.replacement);
        let mut agent = saved_agent(&db, language, language, 1);
        agent.voice.styles = vec!["iwkf".into()];
        agent.personality = personality.original.clone();
        agent.tone = format!("　\t{}\r\n  ", tone.original);
        repo.update(&agent).unwrap();

        agent.personality = personality.replacement.clone();
        agent.tone = tone.replacement.clone();
        expected.push(agent);
    }

    for _ in 0..2 {
        db.refresh_persona_presets().unwrap();
        assert_eq!(repo.list().unwrap(), expected);
    }
    drop((repo, db));

    let conn = Connection::open(&path).unwrap();
    assert_eq!(conn.pragma_query_value::<i64, _>(None, "user_version", |row| row.get(0)).unwrap(), schema::VERSION);
    assert_eq!(schema::structure(&conn).unwrap(), schema::STRUCTURE);
    drop(conn);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn refresh_preserves_each_unmatched_or_blank_field_verbatim() {
    let db = super::memory();
    let repo = SqliteAgentRepository::new(db.clone());
    let texts = snapshot();
    let old_personality = pair(&texts.personalities, "efficient", "ja");
    let old_tone = pair(&texts.tones, "business", "en");
    let edited = old_personality.original.replace('無', "余");
    assert_ne!(edited, old_personality.original);
    let cases = [
        (
            "edited",
            edited.as_str(),
            old_tone.original.as_str(),
            edited.as_str(),
            old_tone.replacement.as_str(),
            &["iwkf"][..],
        ),
        ("empty", old_personality.original.as_str(), "", old_personality.replacement.as_str(), "", &["mivg"][..]),
        ("blank", " \r\n　", "", " \r\n　", "", &[][..]),
        ("custom", "custom personality", "  custom tone\r\n", "custom personality", "  custom tone\r\n", &[][..]),
        (
            "updated",
            old_personality.replacement.as_str(),
            old_tone.replacement.as_str(),
            old_personality.replacement.as_str(),
            old_tone.replacement.as_str(),
            &[][..],
        ),
    ];
    for (id, personality, tone, _, _, _) in cases {
        let mut agent = saved_agent(&db, id, id, 1);
        agent.personality = personality.into();
        agent.tone = tone.into();
        repo.update(&agent).unwrap();
    }

    db.refresh_persona_presets().unwrap();
    for (id, _, _, personality, tone, styles) in cases {
        let agent = repo.get(&AgentId::new(id)).unwrap().unwrap();
        assert_eq!(agent.personality, personality, "{id}");
        assert_eq!(agent.tone, tone, "{id}");
        assert_eq!(agent.voice.styles, styles, "{id}");
    }
}

#[test]
fn refresh_updates_the_legacy_english_kansai_tone_without_adding_styles() {
    let db = super::memory();
    let repo = SqliteAgentRepository::new(db.clone());
    let texts = snapshot();
    let replacement = &pair(&texts.tones, "kansai", "en").replacement;
    let legacy = "A friendly, folksy, down-home way of talking. Relaxed, but always easy to understand.";
    let edited = format!("{legacy} Uses clipped sentences.");
    let cases = [("legacy", legacy, replacement.as_str()), ("edited", edited.as_str(), edited.as_str())];

    for (id, original, _) in cases {
        let mut agent = saved_agent(&db, id, id, 1);
        agent.tone = original.into();
        repo.update(&agent).unwrap();
    }

    for _ in 0..2 {
        db.refresh_persona_presets().unwrap();
        for (id, _, expected) in cases {
            let agent = repo.get(&AgentId::new(id)).unwrap().unwrap();
            assert_eq!(agent.tone, expected, "{id}");
            assert!(agent.voice.styles.is_empty(), "{id}");
        }
    }
}

#[test]
fn a_failed_refresh_rolls_back_prior_row_updates() {
    let db = super::memory();
    let repo = SqliteAgentRepository::new(db.clone());
    let texts = snapshot();
    let tone = pair(&texts.tones, "gentle", "en");
    for id in ["first", "blocked"] {
        let agent = saved_agent(&db, id, id, 1);
        db.with(|conn| {
            conn.execute("UPDATE agents SET tone=?1 WHERE id=?2", params![tone.original, agent.id.as_str()])
        })
        .unwrap();
    }
    db.with(|conn| {
        conn.execute_batch(
            "CREATE TEMP TRIGGER fail_refresh BEFORE UPDATE ON agents
             WHEN OLD.id='blocked' BEGIN SELECT RAISE(ABORT,'refresh test'); END;",
        )
    })
    .unwrap();

    assert!(db.refresh_persona_presets().is_err());
    assert!(repo.list().unwrap().iter().all(|agent| agent.tone == tone.original && agent.voice.styles.is_empty()));
    db.with(|conn| conn.execute_batch("DROP TRIGGER fail_refresh")).unwrap();
    db.refresh_persona_presets().unwrap();
    assert!(repo.list().unwrap().iter().all(|agent| agent.tone == tone.replacement && agent.voice.styles == ["oftg"]));
}
