use std::sync::OnceLock;

use serde::Deserialize;

use crate::locale::Language;
use crate::skill::{bundled_skills, Skill};

const SKILL_NAME: &str = "character-voice";

/// 選択済みの文体はプロンプトで渡すため、同梱版や旧版の案内をスキルとして重ねない。
pub fn is_catalog_skill(skill: &Skill) -> bool {
    skill.builtin_name() == Some(SKILL_NAME)
        || (skill.body.trim_start().lines().next() == Some("# キャラクターの会話")
            && skill.body.contains("](references/catalog.md)"))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VoiceGroup {
    Structure,
    Rhetoric,
    Performance,
}

#[derive(Debug, Clone, Deserialize)]
pub struct VoiceMode {
    pub id: String,
    pub title: String,
    pub aliases: Vec<String>,
    pub group: VoiceGroup,
    pub usage: String,
    pub card: String,
}

#[derive(Deserialize)]
struct Catalog {
    modes: Vec<VoiceMode>,
}

fn resource(path: &str) -> &'static str {
    bundled_skills()
        .iter()
        .find(|skill| skill.folder == SKILL_NAME)
        .and_then(|skill| skill.files.iter().find(|(name, _)| *name == path))
        .map_or("", |(_, content)| *content)
}

pub fn voice_modes() -> &'static [VoiceMode] {
    static MODES: OnceLock<Vec<VoiceMode>> = OnceLock::new();
    MODES.get_or_init(|| {
        serde_json::from_str::<Catalog>(resource("references/catalog.json"))
            .map(|catalog| catalog.modes)
            .unwrap_or_default()
    })
}

pub fn mode_card(mode: &VoiceMode) -> &'static str {
    resource(&format!("references/{}", mode.card))
}

/// その言語で書いた文体カード（`references/modes/<言語>/<id>.md`）。なければ日本語のカード
pub fn mode_card_in(mode: &VoiceMode, language: Language) -> &'static str {
    let localized = match language {
        Language::Ja => "",
        _ => resource(&format!("references/modes/{}/{}.md", language.code(), mode.id)),
    };
    if localized.is_empty() {
        mode_card(mode)
    } else {
        localized
    }
}

pub fn runtime_guide() -> &'static str {
    resource("references/runtime.md")
}
