//! システムプロンプトと会話プロンプトの組み立て（design.md §8）。
//! I/O はしない: 現在日時の文字列・MEMORY.md の内容・スキル・実効権限・時刻の表示方法は引数で受け取る。
//! 基本の役割・専門家の協働指示・マネージャーの返答指示は、そのチャンネルでの役割カード（Agent::role_card_in）から、それ以外の節は振る舞いの設定（Agent::behavior）と実効権限から組み立てる。

mod answering;
mod attachments;
mod audition;
pub use audition::{
    audition_prompt, audition_system_prompt, measure, AuditionScene, PromptGauge, SYSTEM_PROMPT_CAPACITY,
};
mod capabilities;
mod consult;
mod conversation;
mod delegating;
mod global;
mod intent;
pub use global::{global_instructions_section, validate_global_instructions, GLOBAL_INSTRUCTIONS_LIMIT};
mod language;
mod members;
mod memory;
mod modes;
mod notifications;
mod persona;
mod report;
mod rules;
mod safeguards;
mod skills;
mod voice;
mod worktree;
pub use voice::{voice_section, voice_section_with};

pub use conversation::{
    build_conversation_prompt, ConsultSource, HISTORY_LIMIT, MESSAGE_CHAR_LIMIT, PROGRESS_LIMIT, RECENT_CHANNEL_LIMIT,
    TRIGGER_CHAR_LIMIT,
};
pub use intent::{build_intent, INTENT_CHAR_LIMIT, INTENT_MESSAGE_LIMIT};
pub use memory::MEMORY_TAIL_CHARS;

use crate::agent::{Agent, CardPlacement, Permissions};
use crate::attachment::Attachment;
use crate::backend::BackendInfo;
use crate::channel::Channel;
use crate::delegation::Delegation;
use crate::locale::Language;
use crate::memory::MemoryCard;
use crate::message::Message;
use crate::profile::Profile;
use crate::skill::Skill;
use crate::voice::Expressiveness;

/// プロンプトの材料
#[derive(Clone, Copy)]
pub struct PromptContext<'a> {
    /// 実行するエージェント
    pub agent: &'a Agent,
    /// 実効権限（本人の権限とバックエンドの能力から計算したもの）
    pub permissions: Permissions,
    pub channel: &'a Channel,
    /// 全エージェント（削除済みを含んでよい。メンバー・相談相手・発言者の表示に使う）
    pub agents: &'a [Agent],
    /// バックエンドの情報（メンバーの実効権限・表示名・モデルと深さの既定値に使う。分からなければ空）
    pub backends: &'a [BackendInfo],
    /// 人間のプロフィール
    pub me: &'a Profile,
    /// このエージェントのスキル
    pub skills: &'a [Skill],
    /// MEMORY.md の内容（読まなかった・なければ空）
    pub memory: &'a str,
    /// 現在日時の表示（例: "2026年11月8日(日) 15:30"）
    pub now_label: &'a str,
    /// 発言時刻（createdAt のミリ秒）の表示
    pub time_label: &'a dyn Fn(i64) -> String,
    /// 発言に添えられたファイルの絶対パス（エージェントに読んでもらうために伝える）
    pub attachment_path: &'a dyn Fn(&Message, &Attachment) -> String,
    /// このジョブの割り振り（task・report のジョブと、担当者の相談の連鎖。ほかは None）
    pub delegation: Option<&'a Delegation>,
    /// 会話の言語（日本語以外なら「この言語で書く」指示を入れる。呼び出し側がジョブの時点の言語を渡す）
    pub language: Language,
    /// git worktree の実際の置き場（絶対パス。設定がなければ <データフォルダ>/worktrees）
    pub worktree_home: &'a str,
    /// 記憶の棚卸しの候補（自発活動が「記憶の棚卸し」のときだけ。ほかは空）
    pub consolidation: &'a [MemoryCard],
}

/// システムプロンプト: 会話の言語（日本語以外のとき）→ 人格 → 仕事 → ユーザーへの話し方 → 相談・レビューへの答え方 → 割り振りのしかた → 相談のしかた → スキル →
/// 作業場所とメモ → 外の資料の扱いと操作の前の確認 → 場所と共通ルール
pub fn build_system_prompt(ctx: &PromptContext<'_>) -> String {
    build_system_prompt_with_global(ctx, "")
}

/// 個別設定の後、アプリの仕事・権限・必須書式の前に共通指示を置く。
pub fn build_system_prompt_with_global(ctx: &PromptContext<'_>, instructions: &str) -> String {
    build_system_prompt_with_settings(ctx, instructions, Expressiveness::Standard)
}

/// 全体設定（共通指示と「表現の豊かさ」）を反映したシステムプロンプト
pub fn build_system_prompt_with_settings(
    ctx: &PromptContext<'_>,
    instructions: &str,
    expressiveness: Expressiveness,
) -> String {
    let card = ctx.agent.role_card_in(ctx.channel);
    let (consultation, delegation) = match card {
        Some(card) if card.placement == CardPlacement::ReplacesCollaboration => (String::new(), String::new()),
        _ => (answering::consultee_section(ctx), delegating::section(ctx)),
    };
    let sections = [
        language::section(ctx.language),
        persona::section(ctx.agent, card),
        voice_section_with(ctx.agent, ctx.language, expressiveness),
        global_instructions_section(instructions),
        answering::work_section(ctx),
        card.map(|card| card.body.clone()).unwrap_or_default(),
        consultation,
        delegation,
        notifications::section(ctx),
        consult::section(ctx),
        skills::section(ctx.skills, &ctx.permissions),
        memory::section(ctx),
        safeguards::section(ctx),
        rules::section(ctx),
    ];
    sections.into_iter().filter(|section| !section.is_empty()).collect::<Vec<_>>().join("\n")
}
