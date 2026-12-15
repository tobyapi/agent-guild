//! 最上位のフェンスだけを走査する。引用内・外側のコード例は制御ブロックにしない。
use super::{MemoryBlock, Rejection};

#[derive(Clone, Copy)]
pub(super) struct Block<'a> {
    pub open: &'a str,
    pub start: usize,
    pub body: &'a str,
    pub end: usize,
    pub closed: bool,
}

pub(super) fn blocks(text: &str) -> impl Iterator<Item = Block<'_>> {
    let mut rest = text;
    std::iter::from_fn(move || {
        while !rest.is_empty() {
            let start = text.len() - rest.len();
            let open = next_line(&mut rest);
            let line = open.trim_start();
            let Some(marker) = line.chars().next().filter(|c| matches!(c, '`' | '~')) else { continue };
            let width = line.chars().take_while(|c| *c == marker).count();
            if width < 3 {
                continue;
            }
            let begin = text.len() - rest.len();
            while !rest.is_empty() {
                let close_at = text.len() - rest.len();
                let close = next_line(&mut rest);
                let trimmed = close.trim();
                if trimmed.len() >= width && trimmed.chars().all(|c| c == marker) {
                    return Some(Block {
                        open,
                        start,
                        body: &text[begin..close_at],
                        end: text.len() - rest.len(),
                        closed: close == "```",
                    });
                }
            }
            return Some(Block { open, start, body: &text[begin..], end: text.len(), closed: false });
        }
        None
    })
}

fn next_line<'a>(rest: &mut &'a str) -> &'a str {
    let (line, next) = rest.split_once('\n').unwrap_or((rest, ""));
    *rest = next;
    line.trim_end_matches('\r')
}

/// 一度の走査で位置を決める。切り出して初めて末尾になった例を再走査して実行しない。
#[derive(Default)]
pub(crate) struct Blocks<'a> {
    pub tasks: Option<&'a str>,
    skill: Option<Block<'a>>,
    notify: Option<Block<'a>>,
    memory: Vec<Block<'a>>,
    task: Option<Block<'a>>,
    repeated_tasks: bool,
    invalid_notify: bool,
}

pub(crate) fn scan(text: &str) -> Blocks<'_> {
    let mut found = Blocks::default();
    for b in blocks(text) {
        match b.open {
            "```skill-usage" => found.skill = Some(b),
            "```notify" => {
                found.invalid_notify |= found.notify.is_some() || found.skill.is_some();
                found.notify = Some(b);
            }
            open if open
                .trim()
                .strip_prefix("```")
                .is_some_and(|tag| tag.trim().eq_ignore_ascii_case("memory-ops")) =>
            {
                found.memory.push(b);
            }
            open if open.trim().strip_prefix("```").is_some_and(|info| info.trim().eq_ignore_ascii_case("tasks")) => {
                found.repeated_tasks |= found.task.is_some();
                found.task.get_or_insert(b);
                found.tasks.get_or_insert(b.body);
            }
            _ => {}
        }
    }
    found
}

impl<'a> Blocks<'a> {
    pub fn skill(&self, text: &'a str) -> Option<(&'a str, Vec<String>)> {
        let block = self.skill.filter(|b| b.closed && b.end == text.len())?;
        let names = crate::skill_usage::names(block.body)?;
        Some((text[..block.start].trim_end(), names))
    }

    pub fn notification(&self, text: &'a str) -> Option<(&'a str, crate::desktop_notification::NotificationRequest)> {
        let block =
            self.notify.filter(|b| b.closed && !self.invalid_notify && b.end >= text.len() && b.start < text.len())?;
        let prefix = text[..block.start].strip_suffix('\n')?;
        let request = crate::desktop_notification::request(prefix, block.body)?;
        Some((prefix.trim_end(), request))
    }

    pub fn memory(&self, text: &'a str) -> MemoryBlock<'a> {
        let Some(b) = self.memory.first() else { return MemoryBlock::Absent };
        let reason = if self.memory.len() > 1 {
            Rejection::Duplicate
        } else if b.open != "```memory-ops" {
            Rejection::Format
        } else if !b.closed {
            Rejection::Unclosed
        } else if b.end < text.len()
            || self.notify.is_some_and(|n| n.start < b.start)
            || self.skill.is_some_and(|s| s.start < b.start)
            || self.repeated_tasks
            || self.task.is_some_and(|t| !t.closed || t.end > b.start || !text[t.end..b.start].trim().is_empty())
        {
            Rejection::Order
        } else {
            return MemoryBlock::Ops(b.body);
        };
        MemoryBlock::Rejected(reason)
    }

    /// 未確定の記憶を表示・メンション解析に渡さず、前後の文章と tasks はそのまま残す。
    pub fn without_memory(&self, text: &str) -> String {
        let mut visible = String::new();
        let mut from = 0;
        for b in &self.memory {
            visible.push_str(&text[from..b.start]);
            from = b.end.min(text.len());
        }
        visible.push_str(&text[from..]);
        visible
    }

    /// 走査した元の本文（通知より前）と同じ座標で切る。順序を検証済みの記憶欄に使う。
    pub fn before_tasks_or_memory(&self, before_notify: &'a str) -> &'a str {
        let first = self.task.as_ref().or_else(|| self.memory.first());
        &before_notify[..first.map_or(before_notify.len(), |b| b.start)]
    }
}
