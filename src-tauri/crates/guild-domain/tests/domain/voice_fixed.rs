//! 会話の文体「指定」（fixed）: 保存値の規則と、選んだ文体を毎回すべて使わせる指示文。

use guild_domain::prompt::{voice_section, VoiceGuide};
use guild_domain::voice::{appearance_guide, migrate_stored_voice, normalize_voice, voice_modes, VoiceSettings};

use super::voice::{person, prompt, styles};

#[test]
fn voice_fixed_keeps_order_drops_duplicates_and_needs_known_styles() {
    let fixed = |ids: &[&str]| VoiceSettings { mode: "指定".to_owned(), styles: styles(ids), ..Default::default() };
    let saved = normalize_voice(fixed(&["mivg", "em6k", "mivg"])).unwrap();
    assert_eq!((saved.mode.as_str(), saved.styles.clone()), ("fixed", styles(&["mivg", "em6k"])));
    assert_eq!(migrate_stored_voice(saved.clone()), saved, "正しい指定は読み込みでも変えない");
    assert_eq!(normalize_voice(fixed(&[])).unwrap_err().field(), Some("voice"), "1つもなければ保存できない");
    assert_eq!(normalize_voice(fixed(&["mivg", "走り書き"])).unwrap_err().field(), Some("voice"), "id 以外は不可");
    assert_eq!(migrate_stored_voice(fixed(&[])).mode, "auto");
    let auto = VoiceSettings { mode: "auto".to_owned(), styles: styles(&["mivg"]), ..Default::default() };
    assert!(normalize_voice(auto).unwrap().styles.is_empty(), "auto / off では指定を持たない");
    let all: Vec<String> = voice_modes().into_iter().map(|mode| mode.id).collect();
    let every = VoiceSettings { mode: "fixed".to_owned(), styles: all.clone(), ..Default::default() };
    assert_eq!(normalize_voice(every).unwrap().styles, all, "上限はない");
}

#[test]
fn voice_styles_are_omitted_from_json_unless_fixed() {
    let auto = serde_json::to_value(VoiceSettings::default()).unwrap();
    assert_eq!(auto, serde_json::json!({ "mode": "auto", "intensity": "weak" }));
    let fixed = VoiceSettings { mode: "fixed".to_owned(), styles: styles(&["mivg"]), ..Default::default() };
    let value = serde_json::to_value(&fixed).unwrap();
    assert_eq!(value["styles"], serde_json::json!(["mivg"]));
    assert_eq!(serde_json::from_value::<VoiceSettings>(value).unwrap(), fixed);
}

/// 指定では選んだ文体だけを選んだ順に並べ、毎回すべて使わせる。auto の「一つだけ」「報告では演技しない」は入れない
#[test]
fn voice_fixed_requires_every_chosen_style_in_every_reply() {
    let text = prompt("fixed");
    assert!(text.contains("性格: 控えめな司書") && text.contains("口調: 一人称は私。丁寧語"));
    assert!(text.contains("保存設定は「指定」です。下の指定文体を、毎回の返答で必ず全部使ってください。"));
    assert!(text.contains("### 指定文体（3個。毎回すべて使う）\n- 走り書き: 答えを先頭に"));
    let list = text.split("毎回すべて使う）\n").nth(1).unwrap().split("### ").next().unwrap();
    let titles: Vec<&str> = list.lines().map(|line| line.split(':').next().unwrap()).collect();
    assert_eq!(titles, ["- 走り書き", "- 隠喩の語り", "- 割り込む本音"], "選んだ順");
    for mode in voice_modes() {
        assert!(!text.contains(&mode.id));
        let chosen = ["mivg", "hs0y", "o24l"].contains(&mode.id.as_str());
        assert_eq!(text.contains(&format!("- {}: ", mode.title)), chosen, "{}", mode.title);
    }
    for kept in [
        "指定文体を一つも省かずに全部使う",
        "作業の報告・調査結果・レビューや判定・手順説明・作業の相談への回答でも省かない",
        "コード・コマンド・URL・引用・数値・固有名など正確さが要る箇所はそのまま保ち",
        "tasks・notify・a2ui・skill-usage",
        "名前・一人称・性格・口調・関係性は保ち",
        "強度は指定文体すべてに適用する",
        ":t[",
        "\n- 禁止: ",
    ] {
        assert!(text.contains(kept), "{kept}");
    }
    for auto_only in ["一つを選んで", "普段の口調のまま答えてよい", "### 文体の候補", "手順やコードの部分"]
    {
        assert!(!text.contains(auto_only), "{auto_only}");
    }
    let full = voice_section(&person("fixed"), VoiceGuide::Full);
    assert!(full.contains("毎回の返答で必ず全部使ってください") && full.contains(&appearance_guide()));
    assert!(full.contains("- 走り書き: ") && !full.contains("- 否定列挙: "));
}

/// auto と off の節は「指定」を足しても変わらない（文体の並びを持っていても無視する）
#[test]
fn voice_auto_and_off_ignore_styles() {
    for mode in ["auto", "off"] {
        let plain = voice_section(&person(mode), VoiceGuide::Compact);
        let mut with_styles = person(mode);
        with_styles.voice.styles = styles(&["mivg"]);
        assert_eq!(voice_section(&with_styles, VoiceGuide::Compact), plain, "{mode}");
        assert!(!plain.contains("指定文体"), "{mode}");
    }
}
