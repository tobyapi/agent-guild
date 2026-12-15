//! ランナーが返した文章をチャットに投稿する形に整える（design.md §7-4）。

/// 「返答しない」ことを表す出力
pub const PASS_TOKEN: &str = "[PASS]";

/// 投稿できるのは Post だけ。Reaction は発言に付けるメタデータで、本文として再解析しない。
#[derive(Debug, PartialEq, Eq)]
pub enum Reply<'a> {
    Post(String),
    Pass,
    Reaction { emoji: &'a str, note: Option<&'a str> },
}

/// 既存の投稿用窓口。相談の返却も止めたい呼び出し元は parse_reply で Reaction を区別する。
pub fn format_reply(raw: &str, agent_name: &str) -> Option<String> {
    match parse_reply(raw, agent_name) {
        Reply::Post(body) => Some(body),
        Reply::Pass | Reply::Reaction { .. } => None,
    }
}

/// 名前と外側の空白を除いた全体が反応のときだけ受理する。混在・不正な反応は全文を破棄する。
pub fn parse_reply<'a>(raw: &'a str, agent_name: &str) -> Reply<'a> {
    let raw = raw.trim();
    let body = strip_name_prefix(raw, agent_name).trim();
    if body.is_empty() || body == PASS_TOKEN {
        return Reply::Pass;
    }
    // 名前が「[PASS」の場合にも、反応の先頭を名前として切り落とさない。
    const PREFIX: &str = "[PASS:react=";
    if let Some(rest) = raw.strip_prefix(PREFIX).or_else(|| body.strip_prefix(PREFIX)) {
        return rest.strip_suffix(']').and_then(reaction).unwrap_or(Reply::Pass);
    }
    if has_reaction_marker(raw) {
        return Reply::Pass;
    }
    if !body.contains(PASS_TOKEN) {
        return Reply::Post(body.to_owned());
    }
    // 文中の従来の PASS は除く。除去で制御記号がつながっても投稿・実行しない。
    let cleaned = body.replace(PASS_TOKEN, "");
    let text = cleaned.trim();
    if text.is_empty() || has_reaction_marker(text) {
        Reply::Pass
    } else {
        Reply::Post(text.to_owned())
    }
}

const NOTE_LIMIT: usize = 24;

// 試作の相槌は許可リスト方式。複数の記号や、単独の漢字などを通さない。
const REACTIONS: &[&str] =
    &["👍", "👀", "✨", "✅", "🙏", "👏", "🎉", "❤️", "😊", "🙂", "🤔", "🙌", "💡", "👍🏻", "👍🏼", "👍🏽", "👍🏾", "👍🏿"];

fn reaction(value: &str) -> Option<Reply<'_>> {
    let (emoji, note) = match value.split_once(" note=\"") {
        None => (value, None),
        Some((emoji, quoted)) => {
            let note = quoted.strip_suffix('"')?;
            if note.trim().is_empty()
                || note.chars().count() > NOTE_LIMIT
                || note.contains(['"', '[', ']', '\\', '\u{2028}', '\u{2029}'])
                || note.chars().any(char::is_control)
            {
                return None;
            }
            (emoji, Some(note))
        }
    };
    REACTIONS.contains(&emoji).then_some(Reply::Reaction { emoji, note })
}

/// 受理条件より広く検出する。括弧の欠落や大文字小文字・空白の揺れも本文に漏らさない。
fn has_reaction_marker(text: &str) -> bool {
    if !text.contains(['P', 'p']) {
        return false;
    }
    let lower = text.to_ascii_lowercase();
    lower.match_indices("pass").any(|(at, token)| {
        let bracketed = lower[..at].trim_end().ends_with(['[', '［']);
        let tail = lower[at + token.len()..].trim_start();
        match tail.strip_prefix([':', '：']) {
            Some(rest) => {
                bracketed
                    || rest.trim_start().strip_prefix("react").is_some_and(|s| s.trim_start().starts_with(['=', '＝']))
            }
            None => bracketed && tail.starts_with("react"),
        }
    })
}

fn strip_name_prefix<'a>(text: &'a str, agent_name: &str) -> &'a str {
    if agent_name.is_empty() {
        return text;
    }
    text.strip_prefix(agent_name)
        .and_then(|rest| rest.strip_prefix(':').or_else(|| rest.strip_prefix('：')))
        .unwrap_or(text)
}
