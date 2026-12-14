//! 作業場所と MEMORY.md（次回以降の自分へのメモ）。macOS ではメモにも通常の読み書き権限を適用する。
//! ほかの OS では書き込み対応バックエンドのメモ例外を維持する。
//! 作業場所の外にも書ける（writeAnywhere）なら、外のファイルの扱い方も添える。git worktree の置き場は worktree.rs。

use super::PromptContext;
use crate::agent::Permissions;

/// MEMORY.md のうちプロンプトに入れる末尾の文字数
pub const MEMORY_TAIL_CHARS: usize = 4000;

/// ファイルを書けないエージェントへ: MEMORY.md だけは例外
const MEMORY_ONLY: &str = "## メモ
作業場所の MEMORY.md だけは例外として、いつでも読み書きしてかまいません。MEMORY.md は次回以降のあなた自身が読むメモです。覚えておきたいこと（人間の好み、進行中の作業、学んだこと）は MEMORY.md に追記してください。古くなったメモは消してかまいません。
MEMORY.md 以外のファイルは、「できること」にあるとおりにしてください（書き込みを許されていないファイルは作ったり書き換えたりしない）。
";

pub(super) fn section(ctx: &PromptContext<'_>) -> String {
    let permissions = &ctx.permissions;
    let can_write = ctx.backends.iter().find(|backend| backend.id == ctx.agent.backend).is_none_or(|backend| {
        backend.capabilities.write_files && backend.tools_enabled(&ctx.agent.backend_options, &ctx.agent.model)
    });
    let mut text = if permissions.write_files {
        workspace_note(permissions) + &super::worktree::note(permissions, ctx.worktree_home)
    } else if !cfg!(target_os = "macos") && can_write {
        MEMORY_ONLY.to_owned()
    } else {
        String::new()
    };
    if permissions.can_read_memory() && !ctx.memory.trim().is_empty() {
        let memory = tail(ctx.memory.trim(), MEMORY_TAIL_CHARS);
        text.push_str(&format!("\n### MEMORY.md の現在の内容（末尾）\n{memory}\n"));
    }
    text
}

/// 書き込めるエージェント: 作業場所に置き、MEMORY.md には自分で追記する
fn workspace_note(permissions: &Permissions) -> String {
    let mut text = if permissions.can_read_memory() {
        "## 作業場所とメモ
あなたの作業場所（カレントディレクトリ）には自由にファイルを置けます。MEMORY.md は次回以降のあなた自身が読むメモです。覚えておきたいこと（人間の好み、進行中の作業、学んだこと）は MEMORY.md に追記してください。
"
    } else {
        "## 作業場所
あなたの作業場所（カレントディレクトリ）にはファイルを置けます。
"
    }
    .to_owned();
    if permissions.write_anywhere {
        if permissions.read_files && permissions.read_anywhere {
            text.push_str("作業場所の外（このパソコンのほかの場所）のファイルも読み書きできます。");
        } else {
            text.push_str("作業場所の外（このパソコンのほかの場所）にもファイルを書けます。");
        }
        text.push_str("外のファイルは頼まれた範囲だけを変え、メモや下書きは作業場所に置いてください。\n");
    } else if permissions.read_files && permissions.read_anywhere {
        text.push_str(
            "作業場所の外のファイルも読めます。ファイルの作成・編集・削除は作業場所の中だけで行ってください。\n",
        );
    }
    text
}

fn tail(text: &str, max_chars: usize) -> String {
    let count = text.chars().count();
    text.chars().skip(count.saturating_sub(max_chars)).collect()
}
