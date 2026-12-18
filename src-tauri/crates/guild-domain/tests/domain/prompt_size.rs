//! 指示文の大きさの計測: 同じ固定入力から、節ごとの文字数（Unicode の文字数と UTF-16 単位）を出す。
//! `cargo test -p guild-domain --test domain prompt_size -- --nocapture` で表を表示する。

use guild_domain::delegation::{DelegationStatus, SubtaskStatus};
use guild_domain::locale::Language;
use guild_domain::voice::{mode_card_in, voice_modes, VoiceGroup};

use super::prompt_fixture::{build, delegation, history, report_job, task_job};

pub struct Sizes {
    pub voice: usize,
    pub system: usize,
    pub system_utf16: usize,
    pub history: usize,
    pub pending: usize,
    pub conversation: usize,
}

fn chars(text: &str) -> usize {
    text.chars().count()
}

/// start から、ends のうち最初に現れる見出しの直前まで
fn between<'a>(text: &'a str, start: &str, ends: &[&str]) -> &'a str {
    let Some(from) = text.find(start) else {
        return "";
    };
    let rest = &text[from..];
    let to = ends.iter().filter_map(|end| rest[1..].find(end).map(|at| at + 1)).min().unwrap_or(rest.len());
    &rest[..to]
}

pub fn measure(system: &str, conversation: &str) -> Sizes {
    let voice = between(system, "## 会話の表現", &["\n## あなたの仕事", "\n## 全エージェント共通の指示"]);
    let history = between(conversation, "# この会話", &["\n# あなた宛ての未対応の発言", "\n# 割り振ったタスクの結果"]);
    let pending = between(
        conversation,
        if conversation.contains("# 割り振ったタスクの結果") {
            "# 割り振ったタスクの結果"
        } else {
            "# あなた宛ての未対応の発言"
        },
        &["\n# "],
    );
    Sizes {
        voice: chars(voice),
        system: chars(system),
        system_utf16: system.encode_utf16().count(),
        history: chars(history),
        pending: chars(pending),
        conversation: chars(conversation),
    }
}

const REPORT_SCENARIO: &str = "まとめ ja 文体あり";
/// ふだんの場面で選んでおく文体（組み立て・演出・修辞から1つずつ）
const TYPICAL_STYLES: [&str; 3] = ["mivg", "o24l", "hs0y"];

/// 割り振りを受けた作業者の指示文を、その言語で組み立てて測る
pub fn typical_in(language: Language) -> Sizes {
    let history = history();
    let task = task_job(&history);
    let running = delegation([SubtaskStatus::Running, SubtaskStatus::Pending]);
    let (system, conversation) = build("haru", &TYPICAL_STYLES, language, &history[..3], &task, Some(&running));
    measure(&system, &conversation)
}

pub fn scenarios() -> Vec<(&'static str, Sizes)> {
    let history = history();
    let task = task_job(&history);
    let report = report_job(&history);
    let running = delegation([SubtaskStatus::Running, SubtaskStatus::Pending]);
    let mut done = delegation([SubtaskStatus::Done, SubtaskStatus::Done]);
    done.status = DelegationStatus::Reporting;
    let rows = [
        ("割り振り ja 文体あり", "haru", &TYPICAL_STYLES[..], Language::Ja, &history[..3], &task, Some(&running)),
        ("割り振り en 文体あり", "haru", &TYPICAL_STYLES[..], Language::En, &history[..3], &task, Some(&running)),
        ("割り振り ja 文体なし", "haru", &[][..], Language::Ja, &history[..3], &task, Some(&running)),
        (REPORT_SCENARIO, "kaname", &TYPICAL_STYLES[..], Language::Ja, &history[..], &report, Some(&done)),
    ];
    rows.into_iter()
        .map(|(name, subject, voice, language, past, job, delegation)| {
            let (system, conversation) = build(subject, voice, language, past, job, delegation);
            (name, measure(&system, &conversation))
        })
        .collect()
}

#[test]
fn prompt_size_report() {
    println!("| 場面 | 文体 | システム合計 | システム UTF-16 | 会話履歴 | 未対応/結果 | 会話合計 |");
    println!("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
    for (name, size) in scenarios() {
        println!(
            "| {name} | {} | {} | {} | {} | {} | {} |",
            size.voice, size.system, size.system_utf16, size.history, size.pending, size.conversation
        );
        assert!(size.voice > 0 && size.history > 0 && size.pending > 0, "{name}: 節が見つからない");
    }
}

/// Codex のランナーが実行前に拒否する systemPrompt の長さ（UTF-16 単位。agent-runner/src/backends/codex-runtime/options.ts）
pub const CODEX_SYSTEM_PROMPT_LIMIT: usize = 24_000;

// 12,000 は Codex の実上限 24,000 の半分を目安にした独自予算。
// ④場面の使い分け・⑤相槌と :emote・⑥記憶（黒板・整理）の案内を足すため、予算に合わせて既存の節を書き換えず、
// まとめ役のみ 13,000 に広げる。
const REPORT_BUDGET: usize = 13_000;

#[test]
fn prompt_size_typical_system_prompt_stays_within_budget() {
    for (name, size) in scenarios() {
        let budget = if name == REPORT_SCENARIO { REPORT_BUDGET } else { CODEX_SYSTEM_PROMPT_LIMIT / 2 };
        assert!(size.system_utf16 <= budget, "{name}: {} > {budget}", size.system_utf16);
    }
}

/// 文体を選べるだけ選び（組み立ては最長の1つ、修辞と演出は全部）、共通の指示も上限まで入れたときの
/// システムプロンプトの大きさ（UTF-16 単位）と、選んだ文体の数。カードはその言語のものを使う
pub fn maximum_system_utf16(language: Language) -> (usize, usize) {
    let history = history();
    let job = report_job(&history);
    let mut done = delegation([SubtaskStatus::Done, SubtaskStatus::Done]);
    done.status = DelegationStatus::Reporting;
    let all = voice_modes();
    let longest_structure = all
        .iter()
        .filter(|mode| mode.group == VoiceGroup::Structure)
        .max_by_key(|mode| mode_card_in(mode, language).encode_utf16().count())
        .unwrap_or_else(|| panic!("組み立ての文体がありません"));
    let styles: Vec<_> = all
        .iter()
        .filter(|mode| mode.group != VoiceGroup::Structure || mode.id == longest_structure.id)
        .map(|mode| mode.id.as_str())
        .collect();
    let (system, _) = build("kaname", &styles, language, &history, &job, Some(&done));
    let shared =
        guild_domain::prompt::global_instructions_section(&"a".repeat(guild_domain::prompt::GLOBAL_INSTRUCTIONS_LIMIT));
    (system.encode_utf16().count() + shared.encode_utf16().count(), styles.len())
}

#[test]
fn prompt_size_maximum_style_selection_fits_with_room_for_shared_instructions() {
    let (utf16, styles) = maximum_system_utf16(Language::Ja);
    println!("{styles} 文体を選択し共通指示を上限まで入れたシステムプロンプト: {utf16} UTF-16");
    assert!(utf16 < CODEX_SYSTEM_PROMPT_LIMIT, "{utf16}");
}
