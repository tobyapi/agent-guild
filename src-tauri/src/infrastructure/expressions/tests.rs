use std::io::Cursor;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use guild_application::ports::ExpressionSheets;
use guild_domain::agent::{ExpressionSlot, SHEET_CELLS};
use image::{DynamicImage, ImageFormat, Rgba, RgbaImage};

use super::{slice_sheet, ImageExpressionSheets, EXPRESSION_SIDE};

/// 升目ごとに違う色を塗った表情シート
fn sheet(cell: u32) -> Vec<u8> {
    let mut image = RgbaImage::new(cell * 3, cell * 2);
    for (x, y, pixel) in image.enumerate_pixels_mut() {
        let index = (y / cell) * 3 + x / cell;
        *pixel = Rgba([index as u8 * 40, 10, 200, 255]);
    }
    let mut bytes = Cursor::new(Vec::new());
    DynamicImage::ImageRgba8(image).write_to(&mut bytes, ImageFormat::Png).unwrap();
    bytes.into_inner()
}

fn decoded(data_url: &str) -> RgbaImage {
    let encoded = data_url.strip_prefix("data:image/png;base64,").unwrap();
    image::load_from_memory(&STANDARD.decode(encoded).unwrap()).unwrap().to_rgba8()
}

#[test]
fn a_sheet_is_cut_into_the_five_expressions_in_cell_order() {
    let expressions = slice_sheet(&sheet(256)).unwrap();
    assert_eq!(expressions.len(), 5, "左上の通常の表情は保存しない");
    for (index, slot) in SHEET_CELLS.into_iter().enumerate() {
        let Some(slot) = slot else { continue };
        let tile = decoded(&expressions[&slot]);
        assert_eq!((tile.width(), tile.height()), (EXPRESSION_SIDE, EXPRESSION_SIDE));
        assert_eq!(tile.get_pixel(EXPRESSION_SIDE / 2, EXPRESSION_SIDE / 2).0[0], index as u8 * 40, "{slot:?}");
    }
    assert!(expressions.contains_key(&ExpressionSlot::Eureka));
}

#[test]
fn tiny_or_broken_sheets_are_rejected() {
    assert!(slice_sheet(&sheet(64)).is_err(), "1升が小さすぎる");
    assert!(slice_sheet(b"not an image").is_err());
}

#[test]
fn only_image_avatars_are_staged_as_a_reference() {
    let dir = std::env::temp_dir().join(format!("guild-expressions-{}", uuid::Uuid::new_v4()));
    let sheets = ImageExpressionSheets;
    assert_eq!(sheets.stage("🦊", &dir).unwrap(), None);
    let avatar = format!("data:image/png;base64,{}", STANDARD.encode(sheet(64)));
    let path = sheets.stage(&avatar, &dir).unwrap().unwrap();
    assert!(image::load_from_memory(&std::fs::read(&path).unwrap()).is_ok());
    assert!(sheets.stage("data:image/png;base64,@@@", &dir).is_err());
    std::fs::remove_dir_all(dir).unwrap();
}
