use std::collections::HashSet;

use guild_domain::agent::{normalize_agent_input, Agent, AgentInput};
use guild_domain::locale::Language;
use guild_domain::profile::Profile;
use guild_domain::prompt::{build_system_prompt, PromptContext};
use guild_domain::voice::{mode_card, normalize_voice, voice_modes, VoiceSettings};
use serde::Deserialize;
use serde_json::{json, Value};

use super::support::{agent, channel};

#[derive(Deserialize)]
struct Case {
    input: Value,
    expected: Vec<String>,
}

fn styles(ids: &[&str]) -> Vec<String> {
    ids.iter().map(|id| (*id).to_owned()).collect()
}

#[test]
fn voice_migration_matches_the_shared_contract() {
    let cases: Vec<Case> = serde_json::from_str(include_str!("../../../../../contracts/behavior/voice.json")).unwrap();
    for case in cases {
        let saved: VoiceSettings = serde_json::from_value(case.input.clone()).unwrap();
        assert_eq!(saved.styles, case.expected, "{}", case.input);
        let value = serde_json::to_value(&saved).unwrap();
        assert_eq!(value, json!({ "styles": case.expected }));
        assert_eq!(serde_json::from_value::<VoiceSettings>(value).unwrap(), saved);
    }
}

#[test]
fn voice_catalog_has_exactly_the_selected_cards_and_their_operations() {
    let mut ids = HashSet::new();
    assert_eq!(voice_modes().len(), 18);
    for mode in voice_modes() {
        assert!(ids.insert(&mode.id));
        assert_eq!(mode.id.len(), 4);
        assert!(mode.id.chars().all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit()));
        let card = mode_card(mode);
        assert!(card.contains("## 会話で実行する操作"));
        assert!(card.contains(&mode.title));
    }
}

pub fn person(ids: &[&str]) -> Agent {
    let mut person = agent("a1", "worker", "ミナ");
    person.personality = "控えめな司書".to_owned();
    person.tone = "一人称は私。丁寧語".to_owned();
    person.voice = normalize_voice(None, styles(ids));
    person
}

pub fn prompt(ids: &[&str]) -> String {
    let person = person(ids);
    let channel = channel("c1", &["me", "a1"]);
    let profile = Profile::default();
    build_system_prompt(&PromptContext {
        agent: &person,
        permissions: Default::default(),
        channel: &channel,
        agents: &[],
        backends: &[],
        me: &profile,
        skills: &[],
        memory: "",
        now_label: "",
        time_label: &|_| String::new(),
        attachment_path: &|_, _| String::new(),
        delegation: None,
        language: Language::Ja,
        worktree_home: "/guild/worktrees",
        consolidation: &[],
    })
}

#[test]
fn voice_omission_defaults_to_empty_and_direct_input_is_normalized() {
    let mut value: Value = serde_json::from_str(include_str!("../../../../../contracts/ipc/agent-input.json")).unwrap();
    value.as_object_mut().unwrap().remove("voice");
    let mut input: AgentInput = serde_json::from_value(value).unwrap();
    assert_eq!(input.voice, VoiceSettings::default());
    input.voice.styles = styles(&["mmdw", "mivg", "iwkf", "o24l"]);
    assert_eq!(normalize_agent_input(input, None).unwrap().voice.styles, styles(&["mivg", "o24l"]));
}
