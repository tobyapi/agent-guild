//! 会話の文体と、内蔵スキルが持つカタログ。

mod catalog;
mod expressiveness;
mod settings;

pub use catalog::{is_catalog_skill, mode_card, mode_card_in, runtime_guide, voice_modes, VoiceGroup, VoiceMode};
pub use expressiveness::Expressiveness;
pub use settings::{legacy_voice_mode, normalize_voice, VoiceSettings};
