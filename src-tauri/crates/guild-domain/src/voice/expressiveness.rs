//! 全体設定「表現の豊かさ」（settings.json の `expressiveness`。TS の Expressiveness）。
//! 装飾・:emote をどこまで使うかをプロンプトに伝え、画面は動きと音の強さに使う。

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Expressiveness {
    /// 静寂: 装飾も動きも使わない
    Quiet,
    #[default]
    Standard,
    /// 豊か: 気持ちが動く場面では積極的に使う
    Rich,
}

impl Expressiveness {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Quiet => "quiet",
            Self::Standard => "standard",
            Self::Rich => "rich",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        [Self::Quiet, Self::Standard, Self::Rich].into_iter().find(|level| level.as_str() == value)
    }
}
