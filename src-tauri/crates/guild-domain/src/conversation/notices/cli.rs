//! CLI の更新ボタンのお知らせ（更新の結果）。文面の決まりは notices.rs と同じ。

use crate::locale::Language;

/// 更新できたとき
pub fn updated(language: Language, cli: &str, before: &str, after: &str) -> String {
    match language {
        Language::Ja => format!("{cli} を更新しました（{before} → {after}）"),
        Language::En => format!("Updated {cli} ({before} → {after})."),
        Language::ZhHans => format!("已更新 {cli}（{before} → {after}）。"),
        Language::ZhHant => format!("已更新 {cli}（{before} → {after}）。"),
        Language::Ko => format!("{cli}을(를) 업데이트했습니다({before} → {after})."),
    }
}

/// すでに最新だったとき
pub fn latest(language: Language, cli: &str, version: &str) -> String {
    match language {
        Language::Ja => format!("{cli} はすでに最新です（{version}）"),
        Language::En => format!("{cli} is already up to date ({version})."),
        Language::ZhHans => format!("{cli} 已是最新版本（{version}）。"),
        Language::ZhHant => format!("{cli} 已是最新版本（{version}）。"),
        Language::Ko => format!("{cli}은(는) 이미 최신 버전입니다({version})."),
    }
}

/// 更新できなかったとき
pub fn failed(language: Language, cli: &str, reason: &str) -> String {
    match language {
        Language::Ja => format!("{cli} を更新できませんでした: {reason}"),
        Language::En => format!("Could not update {cli}: {reason}"),
        Language::ZhHans => format!("无法更新 {cli}：{reason}"),
        Language::ZhHant => format!("無法更新 {cli}：{reason}"),
        Language::Ko => format!("{cli}을(를) 업데이트할 수 없습니다: {reason}"),
    }
}

/// 使っているエージェントがいるので始めなかったとき（チャットには残さない）
pub fn in_use(language: Language, cli: &str) -> String {
    match language {
        Language::Ja => format!(
            "{cli} を使っているエージェントが作業中なので、更新を始めませんでした。終わってからもう一度押してください"
        ),
        Language::En => {
            format!("An agent using {cli} is working, so the update was not started. Press again when it finishes.")
        }
        Language::ZhHans => format!("有智能体正在使用 {cli} 工作，因此未开始更新。请等其完成后再按一次。"),
        Language::ZhHant => format!("有代理人正在使用 {cli} 工作，因此未開始更新。請等其完成後再按一次。"),
        Language::Ko => format!(
            "{cli}을(를) 사용하는 에이전트가 작업 중이라 업데이트를 시작하지 않았습니다. 끝난 뒤 다시 눌러 주세요."
        ),
    }
}

/// ほかの更新が進んでいるとき（チャットには残さない）
pub fn updating(language: Language) -> &'static str {
    language.pick([
        "ほかの更新が進んでいます。終わるまでお待ちください",
        "Another update is in progress. Wait until it finishes.",
        "另一个更新正在进行，请等待其完成。",
        "另一個更新正在進行，請等待其完成。",
        "다른 업데이트가 진행 중입니다. 끝날 때까지 기다려 주세요.",
    ])
}
