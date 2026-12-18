//! 文体カードの各言語版（`references/modes/<言語>/<id>.md`）: 日本語以外の4言語すべてに全部の文体があり、
//! 指示文の予算に収まる。カードが欠けた言語は日本語のカードに戻るので、欠けに気づけるようここで確かめる。

use guild_domain::locale::Language;
use guild_domain::voice::{mode_card, mode_card_in, voice_modes};

use super::prompt_size::{maximum_system_utf16, typical_in, CODEX_SYSTEM_PROMPT_LIMIT};

fn translated() -> impl Iterator<Item = Language> {
    Language::ALL.into_iter().filter(|language| *language != Language::Ja)
}

/// 1枚の大きさの範囲（UTF-16 単位）。漢字だけで書く中国語は短く、英語と韓国語は長くなる
fn card_range(language: Language) -> std::ops::RangeInclusive<usize> {
    match language {
        Language::ZhHans | Language::ZhHant => 150..=420,
        Language::Ko => 200..=560,
        _ => 250..=560,
    }
}

#[test]
fn every_language_has_its_own_card_for_every_style() {
    for language in translated() {
        for mode in voice_modes() {
            let (code, id) = (language.code(), &mode.id);
            let card = mode_card_in(mode, language);
            assert_ne!(card, mode_card(mode), "{code}/{id}: 日本語のカードに戻っている");
            assert!(card.starts_with("# "), "{code}/{id}: 見出しで始まっていない");
            assert!(card.contains("```text\n"), "{code}/{id}: 応答例がない");
            assert!(!card.contains('\r'), "{code}/{id}: 改行が LF でない");
            let size = card.encode_utf16().count();
            assert!(card_range(language).contains(&size), "{code}/{id}: {size} UTF-16");
        }
    }
}

/// 同じ文体でも言語ごとに別の文章（翻訳の取り違え・写し間違いを見つける）
#[test]
fn cards_differ_between_languages_and_between_styles() {
    let mut seen = std::collections::BTreeSet::new();
    for language in Language::ALL {
        for mode in voice_modes() {
            assert!(seen.insert(mode_card_in(mode, language)), "{}/{}: 同じカードが重複", language.code(), mode.id);
        }
    }
    assert_eq!(seen.len(), Language::ALL.len() * voice_modes().len());
}

#[test]
fn typical_prompts_stay_within_the_budget_in_every_language() {
    for language in translated() {
        let size = typical_in(language);
        println!("{}: 文体 {} / システム {} UTF-16", language.code(), size.voice, size.system_utf16);
        assert!(size.voice > 0, "{}: 文体の節が見つからない", language.code());
        assert!(size.system_utf16 <= CODEX_SYSTEM_PROMPT_LIMIT / 2, "{}: {}", language.code(), size.system_utf16);
    }
}

#[test]
fn the_maximum_style_selection_fits_in_every_language() {
    for language in translated() {
        let (utf16, styles) = maximum_system_utf16(language);
        println!("{}: {styles} 文体 + 共通指示の上限 = {utf16} UTF-16", language.code());
        assert!(utf16 < CODEX_SYSTEM_PROMPT_LIMIT, "{}: {utf16}", language.code());
    }
}
