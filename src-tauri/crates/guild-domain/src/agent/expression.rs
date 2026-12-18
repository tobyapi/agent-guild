//! 表情の差分（TS の ExpressionSlot・AgentExpressions）。通常の表情はアバターそのもので、ここには持たない。

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::AVATAR_MAX_BYTES;
use crate::error::ValidationError;
use crate::locale;

/// 通常以外の5つの表情（思案・喜び・集中・困惑・閃き）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExpressionSlot {
    Thinking,
    Joy,
    Focus,
    Confused,
    Eureka,
}

impl ExpressionSlot {
    pub const ALL: [Self; 5] = [Self::Thinking, Self::Joy, Self::Focus, Self::Confused, Self::Eureka];

    /// 保存で使う識別子
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Thinking => "thinking",
            Self::Joy => "joy",
            Self::Focus => "focus",
            Self::Confused => "confused",
            Self::Eureka => "eureka",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|slot| slot.as_str() == value)
    }
}

/// スロット → 画像（data URL）。画像のないスロットは入らない
pub type AgentExpressions = BTreeMap<ExpressionSlot, String>;

/// 表情シートの升目（3列×2行。左上から右へ、上の段から）。左上は通常の表情で、保存しない
pub const SHEET_COLUMNS: u32 = 3;
pub const SHEET_ROWS: u32 = 2;
pub const SHEET_CELLS: [Option<ExpressionSlot>; 6] = [
    None,
    Some(ExpressionSlot::Thinking),
    Some(ExpressionSlot::Joy),
    Some(ExpressionSlot::Focus),
    Some(ExpressionSlot::Confused),
    Some(ExpressionSlot::Eureka),
];

/// 表情の画像は data URL で、アバターと同じ大きさまで
pub fn validate_expression_image(image: &str) -> Result<(), ValidationError> {
    if !image.starts_with("data:image/") {
        return Err(ValidationError::on(
            "image",
            locale::pick([
                "表情には画像を指定してください",
                "Choose an image for the expression",
                "请为表情选择图片",
                "請為表情選擇圖片",
                "표정에는 이미지를 지정하세요",
            ]),
        ));
    }
    if image.len() > AVATAR_MAX_BYTES {
        return Err(ValidationError::on(
            "image",
            locale::pick([
                "表情の画像が大きすぎます（2MB まで）",
                "The expression image is too large (up to 2 MB)",
                "表情图片过大（最大 2MB）",
                "表情圖片過大（最大 2MB）",
                "표정 이미지가 너무 큽니다(최대 2MB)",
            ]),
        ));
    }
    Ok(())
}

/// 表情シートを描いてもらう依頼。画像を描くモデルへ渡す文で、画面には出さないので英語だけで書く。
/// reference はアバター画像のパス（絵文字のアバターなら None で、avatar の絵文字を題材にする）
pub fn expression_prompt(name: &str, avatar: &str, reference: Option<&str>, output: &str) -> String {
    let character = match reference {
        Some(path) => format!(
            "The character is shown in the image file {path}. Keep the same character, art style, colors and framing in every cell."
        ),
        None => format!(
            "The character is a simple, friendly mascot based on the emoji {avatar}. Keep the same character, art style and colors in every cell."
        ),
    };
    format!(
        "Draw one expression sheet for the character \"{name}\" as a single PNG, 1536x1024 pixels: \
3 columns x 2 rows of equal 512x512 cells, with no gaps, borders, text or labels.\n\
{character} Center the face or bust in each cell on the same plain background.\n\
Cells, left to right, top row then bottom row: 1 neutral, 2 thinking (pondering, eyes looking up), 3 joy (bright smile), \
4 focus (concentrated, determined), 5 confused (troubled, a sweat drop), 6 eureka (a sudden idea, sparkling eyes).\n\
Save the finished PNG to {output}."
    )
}
