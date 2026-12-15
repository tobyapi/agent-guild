//! 最終返答の末尾にある明示的な notify ブロック。引用・説明中のコードは要求にしない。
pub const BODY_LIMIT: usize = 160;

#[derive(Debug, PartialEq, Eq)]
pub struct NotificationRequest {
    pub body: String,
}

/// 左端の完全一致フェンス、1行の本文、1返答1件。前には人間向けの返答と空行を必要とする。
pub fn extract(raw: &str) -> Option<(&str, NotificationRequest)> {
    let raw = raw.trim_end_matches(['\r', '\n', ' ']);
    crate::conversation::reply::scan(raw).notification(raw)
}

pub(crate) fn request(text: &str, body: &str) -> Option<NotificationRequest> {
    let body = body.strip_suffix('\n')?;
    if body.contains('\n')
        || text.trim().is_empty()
        || text.trim() == "[PASS]"
        || !text.rsplit('\n').next().is_some_and(|line| line.trim().is_empty())
        || text.lines().any(|line| line.trim_start().starts_with('<'))
    {
        return None;
    }
    let body = body.strip_suffix('\r').unwrap_or(body);
    if body.chars().any(char::is_control) {
        return None;
    }
    let body = body.trim();
    if body.is_empty() || body.chars().count() > BODY_LIMIT || body.starts_with("```") || body.starts_with("~~~") {
        return None;
    }
    Some(NotificationRequest { body: body.to_owned() })
}
