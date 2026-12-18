//! ランナーが返した文章をチャットに投稿する形に整える（design.md §7-4）。

mod blocks;
mod markers;
use crate::desktop_notification::NotificationRequest;
use crate::memory::{parse_ops, Op, Problem};
pub(crate) use blocks::scan;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Rejection {
    Unclosed,
    Duplicate,
    Order,
    WithPass,
    Format,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MemoryBlock<'a> {
    Absent,
    Ops(&'a str),
    Rejected(Rejection),
}

impl MemoryBlock<'_> {
    pub fn operations(self) -> Result<Vec<Op>, Problem> {
        match self {
            Self::Absent => Ok(Vec::new()),
            Self::Ops(json) => parse_ops(json),
            Self::Rejected(Rejection::WithPass) => Err(Problem::WithPass),
            Self::Rejected(_) => Err(Problem::Format),
        }
    }
}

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
    pub memory_ops: MemoryBlock<'a>,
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
    let mut memory_ops = blocks.memory(before_notify);
    let tasks = blocks.tasks;
    let reply = if memory_ops == MemoryBlock::Absent {
        match classify(before_notify, agent_name).0 {
            Reply::Reaction { .. } if notify.is_some() || tasks.is_some() => Reply::Pass,
            other => other,
        }
    } else {
        let visible = blocks.without_memory(before_notify);
        let (reply, with_pass) = classify(&visible, agent_name);
        if with_pass {
            memory_ops = MemoryBlock::Rejected(Rejection::WithPass);
        } else if matches!(memory_ops, MemoryBlock::Ops(_)) {
            let body = blocks.before_tasks_or_memory(before_notify).trim();
            if strip_name_prefix(body, agent_name).trim().is_empty() {
                memory_ops = MemoryBlock::Rejected(Rejection::Format);
            }
        }
        match reply {
            Reply::Post(body) => Reply::Post(body),
            _ => Reply::Pass,
        }
    };
    let post = matches!(reply, Reply::Post(_));
    ParsedReply {
        reply,
        tasks: tasks.filter(|_| post),
        memory_ops,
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

/// 単独の正常な記号だけを反応として扱う。本文から記号を除いても再実行しない。
/// 第2要素は本文に混ざったものも含め、無回答または相槌の記号があったか。
fn classify<'a>(raw: &'a str, agent_name: &str) -> (Reply<'a>, bool) {
    let raw = raw.trim();
    let body = strip_name_prefix(raw, agent_name).trim();
    if body.is_empty() || body == PASS_TOKEN {
        return (Reply::Pass, body == PASS_TOKEN);
    }
    const PREFIX: &str = "[PASS:react=";
    if let Some(reply) = raw
        .strip_prefix(PREFIX)
        .or_else(|| body.strip_prefix(PREFIX))
        .and_then(|r| r.strip_suffix(']'))
        .and_then(reaction)
    {
        return (reply, true);
    }
    // 記号の一部を名前扱いして残りを投稿しない。
    if raw != body && markers::clean(agent_name).is_some() {
        return (Reply::Pass, true);
    }
    if raw != body && (raw.starts_with(PREFIX) || raw.starts_with("PASS:react=")) {
        return (Reply::Pass, true);
    }
    let plain = body.replace(PASS_TOKEN, "");
    let cleaned = markers::clean(&plain);
    // 表示用の置換は引用・コード内にも及ぶが、記憶を拒否するのは地の文だけ。
    let with_pass = if plain.len() == body.len() { cleaned.is_some() } else { markers::has_pass(body) };
    let text = cleaned.as_deref().unwrap_or(&plain).trim();
    if text.is_empty() || (cleaned.is_some() && markers::only_controls(text)) {
        (Reply::Pass, with_pass)
    } else {
        (Reply::Post(text.to_owned()), with_pass)
    }
}

const NOTE_LIMIT: usize = 24;

// 試作の相槌は許可リスト方式。複数の記号や、単独の漢字などを通さない。
pub const REACTIONS: &[&str] =
    &["👍", "👀", "✨", "✅", "🙏", "👏", "🎉", "❤️", "😊", "🙂", "🤔", "🙌", "💡", "👍🏻", "👍🏼", "👍🏽", "👍🏾", "👍🏿"];

/// 相槌に使える絵文字か（人間のリアクションも同じ一覧から選ぶ）
pub fn is_reaction_emoji(emoji: &str) -> bool {
    REACTIONS.contains(&emoji)
}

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

fn strip_name_prefix<'a>(text: &'a str, agent_name: &str) -> &'a str {
    if agent_name.is_empty() {
        return text;
    }
    text.strip_prefix(agent_name)
        .and_then(|rest| rest.strip_prefix(':').or_else(|| rest.strip_prefix('：')))
        .unwrap_or(text)
}
