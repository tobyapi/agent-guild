use crate::agent::{Agent, Modulation, VoiceIntensity};
use crate::locale::Language;
use crate::voice::{mode_card_in, runtime_guide, voice_modes, Expressiveness};

const APPEARANCE: &str = include_str!("voice_compact.md");
const QUIET: &str = "### 見た目\n全体設定が「静寂」なので、装飾の専用構文（:t・:chars・:path・:::layout・:emote）は使いません。文体は言葉づかいだけで表します。";
const RICH: &str =
    "全体設定が「豊か」なので、気持ちが動く場面では :emote と装飾を積極的に使ってかまいません（1発言に2か所まで）。";

/// 設定を選んだ順で渡す。通常の口調にも共通の規約を適用する。
pub fn voice_section(agent: &Agent) -> String {
    voice_section_with(agent, Language::Ja, Expressiveness::Standard)
}

/// 文体カードは会話の言語のものを使い、見た目の案内は「表現の豊かさ」に合わせる
pub fn voice_section_with(agent: &Agent, language: Language, expressiveness: Expressiveness) -> String {
    let mut text = String::from("## 会話の表現\n");
    text.push_str(runtime_guide().trim_end());
    text.push_str("\n\n");
    match expressiveness {
        Expressiveness::Quiet => text.push_str(QUIET),
        Expressiveness::Standard => text.push_str(APPEARANCE.trim_end()),
        Expressiveness::Rich => {
            text.push_str(APPEARANCE.trim_end());
            text.push('\n');
            text.push_str(RICH);
        }
    }
    let smart = agent.persona.modulation == Modulation::Smart;
    if agent.voice.styles.is_empty() {
        text.push_str("\n\n基本の性格・口調で応答してください。");
        if smart {
            text.push_str(
                "挨拶・雑談・完了の報告では個性を豊かに、作業の指示・エラーや失敗の報告では簡潔・明快にします。",
            );
        }
    } else {
        text.push_str("\n\n### 選んだ文体\n");
        text.push_str(if smart {
            "挨拶・雑談・完了の報告では以下の文体をすべて使い、語彙や構文で特徴が分かるようにしてください。作業の指示・エラーや失敗の報告・数値やコードの説明では文体を弱め、簡潔・明快に伝えます。"
        } else {
            "毎回の返答で以下の文体をすべて使い、語彙や構文で特徴が分かるようにしてください。"
        });
        text.push_str("組み合わせるときは必要に応じて文や段落へ分けます。");
        for id in &agent.voice.styles {
            if let Some(mode) = voice_modes().iter().find(|mode| &mode.id == id) {
                text.push_str("\n\n");
                text.push_str(mode_card_in(mode, language).trim_end());
            }
        }
    }
    text.push_str(intensity(agent.persona.intensity));
    text.push('\n');
    text
}

fn intensity(level: VoiceIntensity) -> &'static str {
    match level {
        VoiceIntensity::Faint => "\n\n文体と演出は「ほのか」に。語尾や一言に香らせる程度にとどめます。",
        VoiceIntensity::Standard => "",
        VoiceIntensity::Rich => {
            "\n\n文体と演出は「濃いめ」に。語彙・構文・リズムではっきり特徴を出します（読みやすさと正確さは保ちます）。"
        }
    }
}
