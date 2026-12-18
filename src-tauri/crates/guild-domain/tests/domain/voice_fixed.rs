//! 選択された文体の順序と、共通ルール付きのシステムプロンプト。

use guild_domain::agent::{Modulation, VoiceIntensity};
use guild_domain::locale::Language;
use guild_domain::prompt::{voice_section, voice_section_with};
use guild_domain::voice::{mode_card, voice_modes, Expressiveness};

use super::voice::{person, prompt};

#[test]
fn voice_uses_every_chosen_style_in_order_and_follows_the_scene_by_default() {
    let selected = ["mivg", "hs0y", "o24l"];
    let text = prompt(&selected);
    assert!(text.contains("性格: 控えめな司書") && text.contains("口調: 一人称は私。丁寧語"));
    assert!(text.contains("挨拶・雑談・完了の報告では以下の文体をすべて使い、語彙や構文で特徴が分かるように"));
    assert!(text.contains("エラーや失敗の報告・数値やコードの説明では文体を弱め"));
    assert_chosen_cards(&text, &selected);
}

#[test]
fn modulation_and_intensity_change_how_strongly_the_voice_shows() {
    let mut always = person(&["mivg"]);
    always.persona.modulation = Modulation::Always;
    let text = voice_section(&always);
    assert!(text.contains("毎回の返答で以下の文体をすべて使い、語彙や構文で特徴が分かるように"));
    assert!(!text.contains("文体を弱め") && !text.contains("「ほのか」") && !text.contains("「濃いめ」"));
    let mut plain = person(&[]);
    assert!(voice_section(&plain).contains("挨拶・雑談・完了の報告では個性を豊かに"));
    plain.persona.modulation = Modulation::Always;
    assert!(!voice_section(&plain).contains("個性を豊かに"), "常時なら、これまでと同じ案内");
    for (level, word) in [(VoiceIntensity::Faint, "「ほのか」"), (VoiceIntensity::Rich, "「濃いめ」")] {
        always.persona.intensity = level;
        assert_eq!(voice_section(&always).matches(word).count(), 1, "{word}");
    }
}

#[test]
fn expressiveness_turns_the_display_syntax_off_or_up() {
    let agent = person(&["o24l"]);
    let quiet = voice_section_with(&agent, Language::Ja, Expressiveness::Quiet);
    assert!(quiet.contains("全体設定が「静寂」") && !quiet.contains(":chars[") && !quiet.contains(":emote["));
    assert!(quiet.contains("# 割り込む本音"), "文体そのものは静寂でも使う");
    let standard = voice_section_with(&agent, Language::Ja, Expressiveness::Standard);
    assert_eq!(standard, voice_section(&agent));
    assert!(standard.contains(":emote[語句]{mood=joy}") && !standard.contains("全体設定が"));
    for mood in ["whisper", "joy", "hesitate", "sigh", "eureka", "serious"] {
        assert!(standard.contains(mood), "{mood}");
    }
    let rich = voice_section_with(&agent, Language::Ja, Expressiveness::Rich);
    assert!(rich.contains("全体設定が「豊か」") && rich.len() > standard.len());
}

#[test]
fn voice_without_styles_keeps_usual_voice_and_shared_rules() {
    let text = voice_section(&person(&[]));
    assert!(text.contains("基本の性格・口調で応答してください"));
    assert!(!text.contains("### 選んだ文体"));
    for selected in [&[][..], &["mivg", "hs0y", "o24l"][..]] {
        let text = prompt(selected);
        assert_chosen_cards(&text, selected);
        for rule in [
            "内容は正確に伝え",
            "コード・コマンド・URL・引用・数値・固有名を保つ",
            "tasks・notify・a2ui・skill-usage",
            "ユーザーの台詞・行動・内心を代筆しない",
            "文体をいくつ使っても、返答を不要に長くしない",
            "### 見た目（専用構文）",
            "表示のためのスキル登録やツール実行は不要",
        ] {
            assert_eq!(text.matches(rule).count(), 1, "{rule}");
        }
    }
}

fn assert_chosen_cards(prompt: &str, selected: &[&str]) {
    let cards: Vec<_> = selected
        .iter()
        .map(|id| {
            let mode = voice_modes()
                .iter()
                .find(|mode| mode.id == *id)
                .unwrap_or_else(|| panic!("文体 {id} が見つかりません"));
            mode_card(mode).trim_end()
        })
        .collect();
    if !cards.is_empty() {
        assert!(prompt.contains(&cards.join("\n\n")), "選んだ順にカード全文を連結する");
    }
    for mode in voice_modes() {
        let heading = format!("# {}", mode.title);
        assert_eq!(
            prompt.lines().filter(|line| *line == heading).count(),
            usize::from(selected.contains(&mode.id.as_str())),
            "{}",
            mode.title
        );
        assert!(!prompt.contains(&mode.id));
    }
}
