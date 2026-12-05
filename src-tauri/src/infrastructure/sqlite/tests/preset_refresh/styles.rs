use guild_application::ports::AgentRepository;
use guild_domain::ids::AgentId;
use guild_domain::voice::{voice_modes, VoiceGroup};
use rusqlite::params;

use super::super::{memory, saved_agent};
use super::{pair, snapshot, SqliteAgentRepository, LANGUAGES};

#[test]
fn refresh_appends_each_mapped_style_in_all_five_languages() {
    let db = memory();
    let repo = SqliteAgentRepository::new(db.clone());
    let texts = snapshot();
    let mappings = [
        (&texts.personalities, "efficient", "mivg"),
        (&texts.personalities, "kuudere", "mivg"),
        (&texts.tones, "business", "iwkf"),
        (&texts.tones, "teacher", "xrsz"),
        (&texts.tones, "gentle", "oftg"),
        (&texts.tones, "kuudere", "iwkf"),
    ];
    let mut expected = Vec::new();
    for (index, (options, preset, style)) in mappings.into_iter().enumerate() {
        for language in LANGUAGES {
            let wording = pair(options, preset, language);
            assert_ne!(wording.original, wording.replacement);
            let id = format!("{index}-{language}");
            let mut agent = saved_agent(&db, &id, &id, 1);
            let field = if index < 2 { &mut agent.personality } else { &mut agent.tone };
            field.clone_from(&wording.original);
            repo.update(&agent).unwrap();
            // Old databases can have either auto or off with an empty style list.
            let old_mode = if index.is_multiple_of(2) { "auto" } else { "off" };
            db.with(|conn| {
                conn.execute(
                    "UPDATE agents SET voice_mode=?2, voice_intensity='strong' WHERE id=?1",
                    params![id, old_mode],
                )
            })
            .unwrap();
            expected.push((agent.id, style));
        }
    }

    for _ in 0..2 {
        db.refresh_persona_presets().unwrap();
        for (id, style) in &expected {
            assert_eq!(repo.get(id).unwrap().unwrap().voice.styles, [*style], "{id:?}");
            let stored = db
                .with(|conn| {
                    conn.query_row("SELECT voice_mode, voice_intensity FROM agents WHERE id=?1", [id.as_str()], |row| {
                        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                    })
                })
                .unwrap();
            assert_eq!(stored, ("fixed".into(), "weak".into()), "{id:?}");
        }
    }
}

#[test]
fn refresh_does_not_append_styles_for_other_presets() {
    let db = memory();
    let repo = SqliteAgentRepository::new(db.clone());
    let texts = snapshot();
    let mut expected = Vec::new();
    for (axis, options, mapped) in [
        ("personality", &texts.personalities, &["efficient", "kuudere"][..]),
        ("tone", &texts.tones, &["business", "teacher", "gentle", "kuudere"][..]),
    ] {
        for wording in options.iter().filter(|row| !mapped.contains(&row.id.as_str())) {
            let id = format!("{axis}-{}-{}", wording.id, wording.language);
            let mut agent = saved_agent(&db, &id, &id, 1);
            if axis == "personality" {
                agent.personality.clone_from(&wording.original);
            } else {
                agent.tone.clone_from(&wording.original);
            }
            repo.update(&agent).unwrap();
            expected.push(agent.id);
        }
    }
    assert_eq!(expected.len(), 165);
    db.refresh_persona_presets().unwrap();
    for id in &expected {
        assert!(repo.get(id).unwrap().unwrap().voice.styles.is_empty(), "{id:?}");
    }
}

#[test]
fn refresh_preserves_style_order_and_resolves_both_style_candidates() {
    let db = memory();
    let repo = SqliteAgentRepository::new(db.clone());
    let texts = snapshot();
    let efficient = pair(&texts.personalities, "efficient", "ja");
    let business = pair(&texts.tones, "business", "ja");
    let gentle = pair(&texts.tones, "gentle", "ja");
    let mut cases: Vec<(&str, &str, Vec<&str>, Vec<&str>)> = vec![
        ("tone-wins", &business.original, vec![], vec!["iwkf"]),
        ("preserve-order", &business.original, vec!["tazi", "g34x"], vec!["tazi", "g34x", "iwkf"]),
        ("distinct-groups", &gentle.original, vec!["tazi"], vec!["tazi", "oftg", "mivg"]),
        ("no-duplicate-rhetoric", &gentle.original, vec!["oftg", "tazi"], vec!["oftg", "tazi", "mivg"]),
    ];
    let structures: Vec<_> = voice_modes().iter().filter(|style| style.group == VoiceGroup::Structure).collect();
    assert_eq!(structures.len(), 7);
    for style in structures {
        // Include the two styles moved into Structure by M-2.
        cases.push((&style.id, &gentle.original, vec!["tazi", &style.id], vec!["tazi", &style.id, "oftg"]));
    }
    for (id, tone, existing, _) in &cases {
        let mut agent = saved_agent(&db, id, id, 1);
        agent.personality.clone_from(&efficient.original);
        agent.tone = (*tone).into();
        agent.voice.styles = existing.iter().map(|style| (*style).into()).collect();
        repo.update(&agent).unwrap();
    }

    db.refresh_persona_presets().unwrap();
    for (id, _, _, expected) in cases {
        assert_eq!(repo.get(&AgentId::new(id)).unwrap().unwrap().voice.styles, expected, "{id}");
    }
}

#[test]
fn refresh_preserves_legacy_style_rows_and_uses_the_current_reader_for_malformed_lists() {
    let db = memory();
    let repo = SqliteAgentRepository::new(db.clone());
    let texts = snapshot();
    let gentle = pair(&texts.tones, "gentle", "ja");
    let cases = [
        ("legacy", r#"["tazi","rwrm","iwkf","tazi"]"#, r#"["tazi","rwrm","iwkf","tazi","oftg"]"#, "strong"),
        ("malformed", r#"["iwkf",false]"#, r#"["oftg"]"#, "weak"),
    ];
    for (id, styles, _, _) in cases {
        saved_agent(&db, id, id, 1);
        db.with(|conn| {
            conn.execute(
                "UPDATE agents SET tone=?2, voice_mode='fixed', voice_intensity='strong', voice_styles_json=?3
                 WHERE id=?1",
                params![id, gentle.original, styles],
            )
        })
        .unwrap();
    }

    db.refresh_persona_presets().unwrap();
    for (id, _, styles, intensity) in cases {
        let stored = db
            .with(|conn| {
                conn.query_row("SELECT voice_styles_json, voice_intensity FROM agents WHERE id=?1", [id], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                })
            })
            .unwrap();
        assert_eq!(stored, (styles.into(), intensity.into()), "{id}");
    }
    assert_eq!(repo.get(&AgentId::new("legacy")).unwrap().unwrap().voice.styles, ["tazi", "rwrm", "oftg"]);
    assert_eq!(repo.get(&AgentId::new("malformed")).unwrap().unwrap().voice.styles, ["oftg"]);
}
