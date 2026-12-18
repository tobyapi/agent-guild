//! 設定ファイルの読み書きで出す文面（いまの言語）。
use std::path::Path;

use guild_domain::locale;

pub(super) fn newer_version() -> &'static str {
    locale::pick([
        "新しい版のアプリの設定ファイルなので、書き換えません",
        "The settings file was made by a newer version of the app, so it was left unchanged",
        "设置文件由较新版本的应用创建，因此未改写",
        "設定檔由較新版本的應用程式建立，因此未改寫",
        "더 새로운 버전의 앱이 만든 설정 파일이라 덮어쓰지 않았습니다",
    ])
}

pub(super) fn unreadable(path: &Path, error: &str) -> String {
    let path = path.display();
    locale::pick([
        format!("{path} を読めません: {error}"),
        format!("Cannot read {path}: {error}"),
        format!("无法读取 {path}：{error}"),
        format!("無法讀取 {path}：{error}"),
        format!("{path}을(를) 읽을 수 없습니다: {error}"),
    ])
}

pub(super) fn malformed(path: &Path) -> String {
    let path = path.display();
    locale::pick([
        format!("{path} の形が正しくありません"),
        format!("{path} is not in the expected format"),
        format!("{path} 的格式不正确"),
        format!("{path} 的格式不正確"),
        format!("{path}의 형식이 올바르지 않습니다"),
    ])
}

pub(super) fn not_saved(error: &str) -> String {
    locale::pick([
        format!("設定を保存できませんでした: {error}"),
        format!("Could not save the settings: {error}"),
        format!("无法保存设置：{error}"),
        format!("無法儲存設定：{error}"),
        format!("설정을 저장할 수 없습니다: {error}"),
    ])
}
