use serde::{Deserialize, Serialize};
use unicode_normalization::UnicodeNormalization;

use super::catalog::{voice_modes, VoiceGroup};

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(from = "StoredVoice")]
pub struct VoiceSettings {
    /// 毎回すべて使う文体（同梱カタログの id、選んだ順）。
    pub styles: Vec<String>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct StoredVoice {
    mode: Option<String>,
    styles: Vec<String>,
}

impl From<StoredVoice> for VoiceSettings {
    fn from(stored: StoredVoice) -> Self {
        normalize_voice(stored.mode.as_deref(), stored.styles)
    }
}

/// 旧 DB や保存形式が持つモード。新しい設定には保存しない。
pub fn legacy_voice_mode(mode: &str) -> Option<&'static str> {
    match mode.nfkc().collect::<String>().trim().to_lowercase().as_str() {
        "auto" | "自動" => Some("auto"),
        "off" | "通常" | "いつもの口調" => Some("off"),
        "fixed" | "指定" => Some("fixed"),
        _ => None,
    }
}

/// 選んだ順を保ち、廃止・未知の ID と重複を外す。組み立ては最初の一つを残す。
pub fn normalize_voice(mode: Option<&str>, styles: Vec<String>) -> VoiceSettings {
    if mode.is_some_and(|mode| legacy_voice_mode(mode) != Some("fixed")) {
        return VoiceSettings::default();
    }
    let mut picked = Vec::new();
    let mut has_structure = false;
    for saved in &styles {
        let id = saved.trim();
        let Some(style) = voice_modes().iter().find(|style| style.id == id) else {
            continue;
        };
        if picked.iter().any(|seen| seen == id) {
            continue;
        }
        if style.group == VoiceGroup::Structure {
            if has_structure {
                continue;
            }
            has_structure = true;
        }
        picked.push(id.to_owned());
    }
    VoiceSettings { styles: picked }
}
