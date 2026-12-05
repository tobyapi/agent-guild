//! 実行時に選んだ文体へ添える表示ガイドの確認。

use guild_domain::prompt::voice_section;
use guild_domain::voice::voice_modes;

use super::voice::person;

#[test]
fn voice_guide_preserves_display_syntax() {
    let text = voice_section(&person(&["o24l"]));
    assert!(text.contains("agent-guild のチャット"));
    for syntax in [":t[", ":chars[", ":path[", ":::layout{rotate=0}", ":::layout{vertical}", "\n- 禁止: "] {
        assert!(text.contains(syntax), "{syntax}");
    }
    assert!(text.contains("コードフェンスやバッククォートで囲む") && text.contains("メンションを入れる"));
    assert!(text.contains("黒・白に固定しない"));
}

#[test]
fn voice_guide_stays_within_budget_for_the_largest_selection() {
    let all: Vec<_> = voice_modes().iter().map(|mode| mode.id.as_str()).collect();
    let text = voice_section(&person(&all));
    let chars = text.chars().count();
    assert!(chars <= 3000, "{chars}");
}
