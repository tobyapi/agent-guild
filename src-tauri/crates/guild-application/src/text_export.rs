//! 文字のファイルの書き出し（人格レシピなど）の検査。書く場所は利用者が OS の保存ダイアログで選ぶ。

use guild_domain::error::ValidationError;
use guild_domain::locale;

use crate::error::{AppError, AppResult};

/// 書き出せる内容の上限（UTF-8 のバイト数）
pub const EXPORT_TEXT_MAX: usize = 256 * 1024;
/// 保存ダイアログに出す名前の上限（文字数）
const FILE_NAME_MAX: usize = 80;
const FALLBACK_NAME: &str = "export.txt";

/// 内容を検査し、保存ダイアログに出す名前を返す（ダイアログを出す前に呼ぶ）
pub fn prepare(file_name: &str, content: &str) -> AppResult<String> {
    if content.len() > EXPORT_TEXT_MAX {
        return Err(AppError::Validation(ValidationError::on(
            "content",
            locale::pick([
                "書き出す内容が大きすぎます",
                "The content to export is too large",
                "要导出的内容过大",
                "要匯出的內容過大",
                "내보낼 내용이 너무 큽니다",
            ]),
        )));
    }
    Ok(safe_file_name(file_name))
}

/// フォルダの区切り・OS が名前に使えない文字・制御文字を `_` にし、前後の空白と末尾の `.` を除く
pub fn safe_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_control() || r#"\/:*?"<>|"#.contains(c) { '_' } else { c })
        .take(FILE_NAME_MAX)
        .collect();
    let trimmed = cleaned.trim().trim_end_matches('.').trim_end();
    if trimmed.is_empty() {
        FALLBACK_NAME.to_owned()
    } else {
        trimmed.to_owned()
    }
}
