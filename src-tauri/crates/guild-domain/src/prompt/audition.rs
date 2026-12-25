//! 人格の確認に使う材料: システムプロンプトの占有量（容量ゲージ）と、保存前の人格で一言を言ってもらう「実声テスト」。

use serde::{Deserialize, Serialize};

use super::{language, persona, voice_section_with, PromptContext};
use crate::agent::Agent;
use crate::locale::Language;
use crate::voice::Expressiveness;

/// システムプロンプトの上限（UTF-16 単位）。いちばん厳しいバックエンド（引数で渡すもの）が受け取れる長さ
pub const SYSTEM_PROMPT_CAPACITY: usize = 24_000;

/// システムプロンプトの占有量（TS の PromptGauge。UTF-16 単位で、JS の length と同じ数え方）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptGauge {
    /// いまの設定で組み立てたシステムプロンプト全体
    pub used: usize,
    /// そのうち人格と文体（利用者が決める部分）
    pub persona: usize,
    pub limit: usize,
}

pub fn measure(ctx: &PromptContext<'_>, instructions: &str, expressiveness: Expressiveness) -> PromptGauge {
    let system = super::build_system_prompt_with_settings(ctx, instructions, expressiveness);
    let persona = persona::section(ctx.agent, ctx.agent.role_card_in(ctx.channel)).encode_utf16().count()
        + voice_section_with(ctx.agent, ctx.language, expressiveness).encode_utf16().count();
    PromptGauge { used: system.encode_utf16().count(), persona, limit: SYSTEM_PROMPT_CAPACITY }
}

/// 台本プレビューの4場面（TS の AuditionScene）
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AuditionScene {
    /// 初対面の挨拶
    Greeting,
    /// 調査完了の報告
    Report,
    /// 専門家としての率直なダメ出し
    Critique,
    /// 失敗時のリカバリー
    Recovery,
}

const RULES: &str = "## 声の試し読み
これは声の試し読みです。道具は使わず、次に示す場面に合う返答を本文だけで1〜3文で書いてください。
tasks・notify・skill-usage・記憶などのブロック、[PASS]、メンションは書きません。出来事は場面の説明にあるものだけを使い、ほかの作業や結果を作り出しません。
";

/// 人格と文体だけのシステムプロンプト（仕事・権限・書式の節は足さない）
pub fn audition_system_prompt(agent: &Agent, language: Language, expressiveness: Expressiveness) -> String {
    let sections = [
        language::section(language),
        persona::section(agent, agent.default_role_card()),
        voice_section_with(agent, language, expressiveness),
    ];
    let mut text = sections.into_iter().filter(|section| !section.is_empty()).collect::<Vec<_>>().join("\n");
    text.push('\n');
    text.push_str(RULES);
    text
}

/// 場面の説明（me は人間の名前）
pub fn audition_prompt(scene: AuditionScene, me: &str, language: Language) -> String {
    let scene = match scene {
        AuditionScene::Greeting => format!(
            "場面: 初対面の挨拶。{me} さんがチャンネルに来て「はじめまして」と声をかけました。自己紹介を兼ねて挨拶してください。"
        ),
        AuditionScene::Report => format!(
            "場面: 調査完了の報告。頼まれていた調査（問い合わせ件数の集計）が終わり、先月より12%減っていたと分かりました。{me} さんへ報告してください。"
        ),
        AuditionScene::Critique => format!(
            "場面: 専門家としての率直なダメ出し。{me} さんの企画書は、対象の利用者が曖昧で、効果の測り方が書かれていません。率直に指摘し、直す方向を1つ示してください。"
        ),
        AuditionScene::Recovery => format!(
            "場面: 失敗時のリカバリー。あなたは頼まれた集計で、対象の期間を1か月取り違えていました。{me} さんへ誤りを認め、すぐ直す段取りを伝えてください。"
        ),
    };
    let reminder = language::reminder(language);
    if reminder.is_empty() {
        scene
    } else {
        format!("{scene}\n\n{reminder}")
    }
}
