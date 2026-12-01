use serde::{Deserialize, Serialize};
use unicode_normalization::UnicodeNormalization;

use crate::{error::ValidationError, locale};

use super::catalog::voice_modes;

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VoiceIntensity {
    #[default]
    Weak,
    Medium,
    Strong,
}

impl VoiceIntensity {
    pub fn label(self) -> &'static str {
        match self {
            Self::Weak => "弱",
            Self::Medium => "中",
            Self::Strong => "強",
        }
    }
}

/// 古い保存データにはないので、自動・弱・指定なしを既定にする。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct VoiceSettings {
    /// auto / off / fixed。旧形式の保存値は読み込み時に auto へ移す。
    pub mode: String,
    pub intensity: VoiceIntensity,
    /// fixed のときに毎回すべて使う文体（同梱カタログの id、選んだ順）。auto / off では空で、JSON には書かない。
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub styles: Vec<String>,
}

impl Default for VoiceSettings {
    fn default() -> Self {
        Self { mode: "auto".to_owned(), intensity: VoiceIntensity::Weak, styles: Vec::new() }
    }
}

const INVALID_MODE: [&str; 5] = [
    "文体は自動・いつもの口調・指定のどれかを選んでください",
    "Choose automatic, usual voice, or fixed styles",
    "请选择自动、平时的语气或指定文体",
    "請選擇自動、平時的語氣或指定文體",
    "자동, 평소 말투, 지정 문체 중 하나를 선택하십시오",
];
const NO_STYLES: [&str; 5] = [
    "指定する文体を1つ以上選んでください",
    "Choose at least one style",
    "请至少选择一种文体",
    "請至少選擇一種文體",
    "문체를 하나 이상 선택하십시오",
];
const UNKNOWN_STYLE: [&str; 5] = [
    "一覧にない文体が指定されています",
    "A style that is not in the list was chosen",
    "指定了列表中没有的文体",
    "指定了清單中沒有的文體",
    "목록에 없는 문체가 지정되었습니다",
];

fn voice_error(message: [&'static str; 5]) -> ValidationError {
    ValidationError::on("voice", locale::pick(message))
}

fn mode_key(mode: &str) -> Option<&'static str> {
    match mode.nfkc().collect::<String>().trim().to_lowercase().as_str() {
        "auto" | "自動" => Some("auto"),
        "off" | "通常" | "いつもの口調" => Some("off"),
        "fixed" | "指定" => Some("fixed"),
        _ => None,
    }
}

/// 指定の文体をカタログの id にそろえる（重複は最初の位置だけ残す）。知らない id があれば None
fn known_styles(styles: &[String]) -> Option<Vec<String>> {
    let modes = voice_modes();
    let mut picked: Vec<String> = Vec::new();
    for style in styles {
        let id = style.trim();
        if !modes.iter().any(|mode| mode.id == id) {
            return None;
        }
        if !picked.iter().any(|seen| seen == id) {
            picked.push(id.to_owned());
        }
    }
    Some(picked)
}

pub fn normalize_voice(mut voice: VoiceSettings) -> Result<VoiceSettings, ValidationError> {
    let mode = mode_key(&voice.mode).ok_or_else(|| voice_error(INVALID_MODE))?;
    voice.mode = mode.to_owned();
    if mode != "fixed" {
        voice.styles.clear();
        return Ok(voice);
    }
    let styles = known_styles(&voice.styles).ok_or_else(|| voice_error(UNKNOWN_STYLE))?;
    if styles.is_empty() {
        return Err(voice_error(NO_STYLES));
    }
    voice.styles = styles;
    Ok(voice)
}

/// 読み込み時の移行。正しい保存値はそのまま、旧番号・文体名・壊れた指定は auto へ移す（強度は保つ）
pub fn migrate_stored_voice(voice: VoiceSettings) -> VoiceSettings {
    let intensity = voice.intensity;
    normalize_voice(voice).unwrap_or_else(|_| VoiceSettings { intensity, ..VoiceSettings::default() })
}
