use std::sync::OnceLock;

use serde::Deserialize;

use crate::skill::bundled_skills;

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
        .find(|skill| skill.folder == "character-voice")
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

pub fn runtime_guide() -> &'static str {
    resource("references/runtime.md")
}
