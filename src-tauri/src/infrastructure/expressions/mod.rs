//! 表情シートの画像処理（ExpressionSheets の実装）: 見本にするアバターを PNG で置く・描かれたシートを升目ごとに切り出す。

#[cfg(test)]
mod tests;

use std::fs;
use std::io::Cursor;
use std::path::{Path, PathBuf};

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use guild_application::ports::ExpressionSheets;
use guild_application::{AppError, AppResult};
use guild_domain::agent::{AgentExpressions, SHEET_CELLS, SHEET_COLUMNS, SHEET_ROWS};
use guild_domain::locale;
use image::imageops::FilterType;
use image::{DynamicImage, ImageFormat};

/// 切り出した表情1つの辺（アバターとして十分で、5枚を保存しても重くならない大きさ）
pub const EXPRESSION_SIDE: u32 = 256;
/// シートとして受け取る大きさの範囲（1升が小さすぎる・全体が大きすぎるものは使わない）
const SHEET_MIN_SIDE: u32 = 192;
const SHEET_MAX_SIDE: u32 = 4096;
const REFERENCE_FILE: &str = "avatar.png";

pub struct ImageExpressionSheets;

impl ExpressionSheets for ImageExpressionSheets {
    fn stage(&self, avatar: &str, dir: &Path) -> AppResult<Option<PathBuf>> {
        let Some((_, encoded)) = avatar.strip_prefix("data:image/").and_then(|rest| rest.split_once(";base64,")) else {
            return Ok(None);
        };
        let bytes = STANDARD.decode(encoded.as_bytes()).map_err(|_| unusable())?;
        let image = image::load_from_memory(&bytes).map_err(|_| unusable())?;
        fs::create_dir_all(dir).map_err(storage)?;
        let path = dir.join(REFERENCE_FILE);
        fs::write(&path, png(&image)?).map_err(storage)?;
        Ok(Some(path))
    }

    fn slice(&self, sheet: &Path) -> AppResult<AgentExpressions> {
        let bytes = fs::read(sheet).map_err(storage)?;
        slice_sheet(&bytes)
    }
}

/// 3列×2行の升目に等分し、各升を中央の正方形に切って縮める
pub fn slice_sheet(bytes: &[u8]) -> AppResult<AgentExpressions> {
    let sheet = image::load_from_memory(bytes).map_err(|_| unusable())?;
    let (width, height) = (sheet.width(), sheet.height());
    let (cell_width, cell_height) = (width / SHEET_COLUMNS, height / SHEET_ROWS);
    if cell_width.min(cell_height) < SHEET_MIN_SIDE || width.max(height) > SHEET_MAX_SIDE {
        return Err(unusable());
    }
    let side = cell_width.min(cell_height);
    let mut expressions = AgentExpressions::new();
    for (index, slot) in SHEET_CELLS.into_iter().enumerate() {
        let Some(slot) = slot else { continue };
        let (column, row) = (index as u32 % SHEET_COLUMNS, index as u32 / SHEET_COLUMNS);
        let x = column * cell_width + (cell_width - side) / 2;
        let y = row * cell_height + (cell_height - side) / 2;
        let cell =
            sheet.crop_imm(x, y, side, side).resize_exact(EXPRESSION_SIDE, EXPRESSION_SIDE, FilterType::Triangle);
        expressions.insert(slot, format!("data:image/png;base64,{}", STANDARD.encode(png(&cell)?)));
    }
    Ok(expressions)
}

fn png(image: &DynamicImage) -> AppResult<Vec<u8>> {
    let mut bytes = Cursor::new(Vec::new());
    image.write_to(&mut bytes, ImageFormat::Png).map_err(|error| AppError::Storage(error.to_string()))?;
    Ok(bytes.into_inner())
}

fn storage(error: std::io::Error) -> AppError {
    AppError::Storage(error.to_string())
}

fn unusable() -> AppError {
    AppError::Runtime(
        locale::pick([
            "描かれた表情シートを使えませんでした。もう一度生成してください",
            "The generated expression sheet couldn't be used. Please generate again.",
            "生成的表情表无法使用。请重新生成。",
            "產生的表情表無法使用。請重新產生。",
            "생성된 표정 시트를 사용할 수 없습니다. 다시 생성하십시오.",
        ])
        .to_owned(),
    )
}
