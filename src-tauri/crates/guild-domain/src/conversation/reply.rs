//! ランナーが返した文章をチャットに投稿する形に整える（design.md §7-4）。

mod blocks;
use crate::desktop_notification::NotificationRequest;
pub(crate) use blocks::scan;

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

/// 構文と返答種別を確定した後、呼び出し側が権限を確認する。
#[derive(Debug)]
pub struct ParsedReply<'a> {
    pub reply: Reply<'a>,
    pub tasks: Option<&'a str>,
    pub memory_ops: Option<&'a str>,
    pub notify: Option<NotificationRequest>,
    pub declared: Vec<String>,
    notify_suffix: &'a str,
}

impl ParsedReply<'_> {
    /// 通知しない途中投稿・権限のない投稿では従来どおり通知ブロックを表示する。
    pub fn retain_notify(&mut self) {
        if let (Some(_), Reply::Post(text)) = (self.notify.take(), &mut self.reply) {
            text.push_str(self.notify_suffix);
        }
    }
}

pub fn parse_output<'a>(raw: &'a str, agent_name: &str) -> ParsedReply<'a> {
    let raw = raw.trim_end();
    let blocks = scan(raw);
    let (text, declared) = blocks.skill(raw).unwrap_or((raw, Vec::new()));
    let (before_notify, notify) = match blocks.notification(text) {
        Some((body, request)) => (body, Some(request)),
        None => (text, None),
    };
    let (content, memory_ops) = blocks.memory(before_notify);
    let tasks = blocks.tasks;
    let mut reply = classify(content, agent_name);
    if matches!(reply, Reply::Reaction { .. }) && (content != text || tasks.is_some()) {
        reply = Reply::Pass;
    }
    let post = matches!(reply, Reply::Post(_));
    ParsedReply {
        reply,
        tasks: tasks.filter(|_| post),
        memory_ops: memory_ops.filter(|_| post && !content.contains(PASS_TOKEN)),
        notify: notify.filter(|_| post),
        declared,
        notify_suffix: text[before_notify.len()..].trim_end(),
    }
}

pub fn parse_reply<'a>(raw: &'a str, agent_name: &str) -> Reply<'a> {
    let mut parsed = parse_output(raw, agent_name);
    parsed.retain_notify();
    parsed.reply
}

/// 名前と外側の空白を除いた全体が反応のときだけ受理する。混在・不正な反応は全文を破棄する。
fn classify<'a>(raw: &'a str, agent_name: &str) -> Reply<'a> {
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
    let mut from = 0;
    for b in blocks::blocks(text) {
        if prose_marker(&text[from..b.start]) {
            return true;
        }
        from = b.end;
    }
    prose_marker(&text[from..])
}

fn prose_marker(text: &str) -> bool {
    text.lines().filter(|line| !line.trim_start().starts_with('>')).any(|line| {
        let mut rest = line;
        while let Some(at) = rest.find('`') {
            if reserved(&rest[..at]) {
                return true;
            }
            let code = &rest[at..];
            let width = code.len() - code.trim_start_matches('`').len();
            let mut after = &code[width..];
            loop {
                let Some(end) = after.find('`') else {
                    return reserved(&code[width..]);
                };
                let closing = &after[end..];
                after = closing.trim_start_matches('`');
                if closing.len() - after.len() == width {
                    break;
                }
            }
            rest = after;
        }
        reserved(rest)
    })
}

fn reserved(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    lower.match_indices("pass").any(|(at, token)| {
        let bracketed = lower[..at].trim_end().ends_with(['[', '［']);
        let tail = lower[at + token.len()..].trim_start();
        let colon = tail.strip_prefix([':', '：']);
        let Some(after) = colon.unwrap_or(tail).trim_start().strip_prefix("react") else { return false };
        let equals = after.trim_start().starts_with(['=', '＝']);
        (bracketed && (after.is_empty() || after.starts_with([']', '］']) || equals)) || (colon.is_some() && equals)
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
