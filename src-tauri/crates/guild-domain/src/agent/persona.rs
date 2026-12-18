//! 4層ペルソナのうち、役割・性格・口調・文体の選択（既存の項目）以外の設定（TS の Persona）。
//! 1つの JSON として保存する。古いデータにない項目は既定値で読む。

use serde::{Deserialize, Serialize};

/// 個別の仕事ルールの上限（プロンプト全体の上限を圧迫しないように）
pub const INSTRUCTIONS_MAX_CHARS: usize = 4000;
/// 呼称（一人称など）1つの上限
pub const SLOT_MAX_CHARS: usize = 40;
const AXIS_RANGE: i8 = 2;

/// 思考コンパス。各軸は -2〜2（0 は指定なし）
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct MindAxes {
    /// 負: 慎重・検証重視 ／ 正: 大胆・試行重視
    pub boldness: i8,
    /// 負: 結論ファースト ／ 正: 共感・背景重視
    pub empathy: i8,
    /// 負: 収束・批評型 ／ 正: 発散・アイデア型
    pub divergence: i8,
}

/// 呼称（空は指定なし）
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AddressSlots {
    /// 一人称
    pub first_person: String,
    /// 人間の呼び方
    pub user: String,
    /// 仲間（ほかのエージェント）の呼び方
    pub peers: String,
    /// 口癖・語尾
    pub catchphrase: String,
}

/// 文体の濃さ
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum VoiceIntensity {
    Faint,
    #[default]
    Standard,
    Rich,
}

/// 場面モジュレーション: 文体や演出をいつ出すか
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Modulation {
    /// 挨拶・雑談・完了報告では豊かに、実務・エラーの報告では明快に
    #[default]
    Smart,
    /// いつでも
    Always,
}

/// 固有の音色モチーフ（音色の名前と、基準音からの半音数2つ）。音色の一覧は画面側が持つ
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Motif {
    pub timbre: String,
    pub notes: [u8; 2],
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Persona {
    /// 第1層: 個別の仕事ルール
    pub instructions: String,
    /// 第2層: 思考コンパス
    pub axes: MindAxes,
    /// 第3層: 呼称
    pub address: AddressSlots,
    /// 第3層: 文体の濃さ
    pub intensity: VoiceIntensity,
    /// 第4層: 場面モジュレーション
    pub modulation: Modulation,
    /// 固有の音色（None は ID から自動で決める）
    pub motif: Option<Motif>,
}

impl Persona {
    /// 前後の空白を除き、範囲に収める。仕事ルールが長すぎれば、超えた字数を Err で返す
    pub fn normalize(&mut self) -> Result<(), usize> {
        self.instructions = self.instructions.trim().to_owned();
        let length = self.instructions.chars().count();
        if length > INSTRUCTIONS_MAX_CHARS {
            return Err(length - INSTRUCTIONS_MAX_CHARS);
        }
        for axis in [&mut self.axes.boldness, &mut self.axes.empathy, &mut self.axes.divergence] {
            *axis = (*axis).clamp(-AXIS_RANGE, AXIS_RANGE);
        }
        let address = &mut self.address;
        for slot in [&mut address.first_person, &mut address.user, &mut address.peers, &mut address.catchphrase] {
            *slot = slot.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(SLOT_MAX_CHARS).collect();
        }
        if let Some(motif) = &mut self.motif {
            motif.timbre = motif.timbre.trim().chars().take(SLOT_MAX_CHARS).collect();
            motif.notes = motif.notes.map(|note| note.min(24));
        }
        Ok(())
    }
}
