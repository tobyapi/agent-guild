use crate::agent::Agent;
use crate::voice::{mode_card, runtime_guide, voice_modes};

const APPEARANCE: &str = include_str!("voice_compact.md");

/// 設定を選んだ順で渡す。通常の口調にも共通の規約を適用する。
pub fn voice_section(agent: &Agent) -> String {
    let mut text = String::from("## 会話の表現\n");
    text.push_str(runtime_guide().trim_end());
    text.push_str("\n\n");
    text.push_str(APPEARANCE.trim_end());
    if agent.voice.styles.is_empty() {
        text.push_str("\n\n基本の性格・口調で応答してください。");
    } else {
        text.push_str("\n\n### 選んだ文体\n毎回の返答で以下の文体をすべて使い、語彙や構文で特徴が分かるようにしてください。組み合わせるときは必要に応じて文や段落へ分けます。");
        for id in &agent.voice.styles {
            if let Some(mode) = voice_modes().iter().find(|mode| &mode.id == id) {
                text.push_str("\n\n");
                text.push_str(mode_card(mode).trim_end());
            }
        }
    }
    text.push('\n');
    text
}
