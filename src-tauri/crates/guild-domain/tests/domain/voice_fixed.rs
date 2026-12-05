//! 選択された文体の順序と、共通ルール付きのシステムプロンプト。

use guild_domain::prompt::voice_section;
use guild_domain::voice::voice_modes;

use super::voice::{person, prompt};

#[test]
fn voice_uses_every_chosen_style_in_every_reply_in_order() {
    let selected = ["mivg", "hs0y", "o24l"];
    let text = prompt(&selected);
    assert!(text.contains("性格: 控えめな司書") && text.contains("口調: 一人称は私。丁寧語"));
    assert!(text.contains("毎回の返答で以下の文体をすべて使い、語彙や構文で特徴が分かるように"));
    let list = text.split_once("- 走り書き").unwrap().1;
    assert!(list.find("- 隠喩の語り").unwrap() < list.find("- 割り込む本音").unwrap());
    assert!(text.contains("- 走り書き: 答えを先頭に"));
    assert!(text.contains("- 割り込む本音: 自分の短い内心を括弧に入れ"));
    for mode in voice_modes() {
        assert!(!text.contains(&mode.id));
        assert_eq!(
            text.matches(&format!("- {}: ", mode.title)).count(),
            usize::from(selected.contains(&mode.id.as_str()))
        );
    }
    for obsolete in ["保存された強度", "一つを選んで", "報告では演技しない", "### 文体の候補"]
    {
        assert!(!text.contains(obsolete), "{obsolete}");
    }
}

#[test]
fn voice_without_styles_keeps_usual_voice_and_shared_rules() {
    let text = voice_section(&person(&[]));
    assert!(text.contains("基本の性格・口調で応答してください"));
    assert!(!text.contains("### 選んだ文体"));
    for selected in [&[][..], &["mivg", "hs0y", "o24l"][..]] {
        let text = prompt(selected);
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
