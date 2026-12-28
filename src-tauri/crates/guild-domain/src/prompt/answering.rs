//! 仕事の節（役割ごとの指示と、相談・レビューへの答え方は役割カード）。

use super::{capabilities, PromptContext};

/// 全員: 何をする人か（役割と得意分野）と、実効権限で「できること」
pub(super) fn work_section(ctx: &PromptContext<'_>) -> String {
    format!(
        "## あなたの仕事
人間や仲間から頼まれたことに、あなたの役割と得意分野を活かして応えます。{}
",
        capabilities::describe(ctx)
    )
}
