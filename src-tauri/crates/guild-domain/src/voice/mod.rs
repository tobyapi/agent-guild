//! 会話の文体と、内蔵スキルが持つカタログ。

mod catalog;
mod settings;

pub use catalog::{is_catalog_skill, mode_card, runtime_guide, voice_modes, VoiceGroup, VoiceMode};
pub use settings::{legacy_voice_mode, normalize_voice, VoiceSettings};
