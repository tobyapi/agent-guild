//! 実効権限から「できること」の文面と、メンバー一覧に載せる要約を作る。

use super::PromptContext;
use crate::agent::Permissions;
use crate::backend::MidRunPost;

/// 投稿用の道具は個別権限とは別に、バックエンドの設定とモデルの対応状況で決まる。
pub(super) fn mid_run_post(ctx: &PromptContext<'_>) -> Option<MidRunPost> {
    let backend = ctx.backends.iter().find(|backend| backend.id == ctx.agent.backend)?;
    backend.mid_run_post.filter(|method| {
        *method != MidRunPost::Tool || backend.tools_enabled(&ctx.agent.backend_options, &ctx.agent.model)
    })
}

/// 例: 「Web検索・Webページの閲覧・作業場所でのファイルの読み書き・スキルの利用ができます。」
pub(super) fn describe(ctx: &PromptContext<'_>) -> String {
    let permissions = &ctx.permissions;
    let mut abilities = Vec::new();
    if permissions.web_search {
        abilities.push("Web検索");
    }
    if permissions.web_fetch {
        abilities.push("Webページの閲覧");
    }
    match (permissions.read_files, permissions.read_anywhere, permissions.write_files, permissions.write_anywhere) {
        (true, true, true, true) => abilities.push("作業場所の外も含めたファイルの読み書き"),
        (true, true, true, false) => {
            abilities.push("作業場所の外も含めたファイルの読み取りと作業場所でのファイル作成・編集");
        }
        (true, false, true, true) => {
            abilities.push("作業場所でのファイルの読み取りと作業場所の外も含めたファイルの作成・編集");
        }
        (true, _, true, _) => abilities.push("作業場所でのファイルの読み書き"),
        (true, true, false, _) => abilities.push("作業場所の外も含めたファイルの読み取り"),
        (true, _, false, _) => abilities.push("ファイルの読み取り"),
        (false, _, true, true) => abilities.push("作業場所の外も含めたファイルの作成・編集"),
        (false, _, true, false) => abilities.push("作業場所でのファイルの作成・編集"),
        _ => (),
    }
    if permissions.run_commands {
        abilities.push("コマンドの実行");
    }
    if permissions.skills {
        abilities.push("スキルの利用");
    }
    if mid_run_post(ctx) == Some(MidRunPost::Tool) {
        abilities.push("作業中の進捗投稿");
    }
    let mut text = if abilities.is_empty() {
        "ツールは使えないので、会話だけで答えます。".to_owned()
    } else {
        format!("{}ができます。", abilities.join("・"))
    };
    if !permissions.write_files {
        text.push_str("ファイルの作成・編集はできません。");
    }
    text
}

/// メンバー一覧に載せる要約（例: 「Web 検索・ファイル作成」）
pub(super) fn summary(permissions: &Permissions) -> String {
    let abilities: Vec<&str> = [
        (permissions.web_search, "Web 検索"),
        (permissions.web_fetch, "Web 閲覧"),
        (permissions.write_files && !permissions.write_anywhere, "ファイル作成"),
        (permissions.write_files && permissions.write_anywhere, "ファイル作成（PC 全体）"),
        (permissions.read_files && permissions.read_anywhere, "ファイル読み取り（PC 全体）"),
        (permissions.read_files && !permissions.read_anywhere && !permissions.write_files, "ファイルの読み取り"),
        (permissions.run_commands, "コマンド実行"),
        (permissions.skills, "スキル"),
    ]
    .into_iter()
    .filter_map(|(allowed, label)| allowed.then_some(label))
    .collect();
    if abilities.is_empty() {
        "会話のみ".to_owned()
    } else {
        abilities.join("・")
    }
}
