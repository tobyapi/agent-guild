//! 忘却の力学（LLM は呼ばない）。保持スコア S(t) = I0 · (1 + ln(1 + R)) · e^(−λ (t − t_last))。
//! I0 は重要度、R は想起された回数、λ は種別ごとの減衰率、t_last は最後に想起された（なければ作られた）時刻。

use super::Class;

const DAY_MS: f64 = 86_400_000.0;
/// これを下回ったエピソード記憶は氷室へ沈める（消さない。関係する話題が出れば浮かび上がる）
pub const SINK_THRESHOLD: f64 = 0.5;
/// 一時メモは、最後に使ってからこの日数が過ぎたら完全に消す
pub const SCRATCH_TTL_DAYS: f64 = 14.0;

impl Class {
    /// 半減期（日）
    fn half_life_days(self) -> f64 {
        match self {
            Self::Scratch => 3.0,
            Self::Note => 30.0,
            Self::Lesson => 180.0,
        }
    }
}

fn days(idle_ms: i64) -> f64 {
    idle_ms.max(0) as f64 / DAY_MS
}

/// いまの保持スコア。idle_ms は最後に想起されてからの経過
pub fn retention(importance: u8, recalls: u32, class: Class, idle_ms: i64) -> f64 {
    let lambda = std::f64::consts::LN_2 / class.half_life_days();
    f64::from(importance) * (1.0 + f64::from(recalls).ln_1p()) * (-lambda * days(idle_ms)).exp()
}

/// 氷室へ沈めるか
pub fn sunk(importance: u8, recalls: u32, class: Class, idle_ms: i64) -> bool {
    retention(importance, recalls, class, idle_ms) < SINK_THRESHOLD
}

/// 完全に消すか（期限つきの一時メモだけ）
pub fn expired(class: Class, idle_ms: i64) -> bool {
    class == Class::Scratch && days(idle_ms) > SCRATCH_TTL_DAYS
}
