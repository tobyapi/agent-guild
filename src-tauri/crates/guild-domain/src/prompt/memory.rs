//! 作業場所と MEMORY.md（書き込めるエージェントが自分で書くメモ）、アプリが仲介する記憶欄（memory-ops）の案内。
//! 記憶欄はファイルの権限に関係なく全員が使える（保存するのはアプリ）。MEMORY.md は通常の読み書き権限に従う。
//! 作業場所の外にも書ける（writeAnywhere）なら、外のファイルの扱い方も添える。git worktree の置き場は worktree.rs。

use super::PromptContext;
use crate::agent::Permissions;

/// MEMORY.md のうちプロンプトに入れる末尾の文字数
pub const MEMORY_TAIL_CHARS: usize = 4000;

/// ファイルを書けないエージェントへ: これまでの MEMORY.md は読むだけ
const READ_ONLY_MEMO: &str = "## これまでのメモ
MEMORY.md は読むだけです（書き換えられません）。新しく覚えることは、出力のルールにある記憶欄に書いてください。
";

pub(super) fn section(ctx: &PromptContext<'_>) -> String {
    let permissions = &ctx.permissions;
    let readable = permissions.can_read_memory() && !ctx.memory.trim().is_empty();
    let mut text = if permissions.write_files {
        workspace_note(permissions) + &super::worktree::note(permissions, ctx.worktree_home)
    } else if readable {
        READ_ONLY_MEMO.to_owned()
    } else {
        String::new()
    };
    if readable {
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

/// 記憶欄に何を書くか。MEMORY.md に書ける人は、好みや作業メモをそちらへ。書けない人は記憶欄だけがメモ
fn purpose(permissions: &Permissions) -> &'static str {
    if permissions.write_files && permissions.can_read_memory() {
        "- このチャンネルで決まったことだけを記憶欄に書きます。人間の好みや作業メモは MEMORY.md へ。アプリが記憶欄を保存し、関連する話題で示します。"
    } else {
        "- 覚えておきたいことは記憶欄に書きます（ファイルには書けないので、これがあなたのメモです）。このチャンネルで決まったことは scope を channel、人間の好みやどこでも使う教訓は scope を global に。アプリが保存し、関連する話題で示します。"
    }
}

/// 出力のルールに入れる、記憶欄（memory-ops）の書き方
pub(super) fn ops_rules(ctx: &PromptContext<'_>) -> String {
    format!(
        r#"
{purpose}
- 記憶のJSONは1行で1〜8件。bodyは改行なしの1〜300字（前後の空白不可）、importanceは1〜5。
- kind は episode（関連する話題で示す）・core（常に示す少数の原則）・board（scope は channel だけ。チャンネルの黒板に載り、メンバー全員に渡る。現在の目的・決定事項・成果物の場所）。class（省略可）は scratch（数日で忘れる作業メモ）・note・lesson（長く残す教訓）。
- 示された記憶や黒板の各行の先頭の数字が id です。変わった内容は {{"op":"SUPERSEDE","id":3,"body":"…"}} で置き換え、{{"op":"FORGET","id":3}} で消し、{{"op":"MERGE","ids":[3,5],"importance":4,"body":"…"}} で複数を1件の教訓にまとめます。
- tasksと記憶の間に本文やa2uiは不可。途中投稿（post）の記憶は無効。記憶は相槌・[PASS] と併用不可。記憶の例
```memory-ops
[{{"op":"ADD","scope":"channel","kind":"episode","importance":3,"body":"要点"}}]
```"#,
        purpose = purpose(&ctx.permissions),
    )
}

fn tail(text: &str, max_chars: usize) -> String {
    let count = text.chars().count();
    text.chars().skip(count.saturating_sub(max_chars)).collect()
}
