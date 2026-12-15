//! ⑤統合までの差し替え箇所。記憶ブロックだけを外し、既存の各デコーダに本文を返す。
use super::{parse_ops, Op, Problem};
use crate::{conversation::format_reply, desktop_notification, skill_usage};

const OPEN: &str = "```memory-ops";
const CLOSE: &str = "```";

// Only top-level fences can be controls. Ignore examples inside longer fences.
fn headers(raw: &str) -> Vec<(usize, &str)> {
    let mut open = None;
    let mut found = Vec::new();
    for (i, line) in raw.lines().enumerate() {
        let line = line.trim_start();
        if open.is_none() && line.trim_end().eq_ignore_ascii_case("memory-ops") {
            found.push((i, "memory-ops"));
            continue;
        }
        let Some(c @ ('`' | '~')) = line.chars().next() else { continue };
        let n = line.chars().take_while(|&ch| ch == c).count();
        if n < 3 {
            continue;
        }
        let tag = line[n..].trim();
        match open {
            Some((marker, len, _)) if c == marker && n >= len && tag.is_empty() => open = None,
            Some((_, _, true)) if tag.eq_ignore_ascii_case("memory-ops") => found.push((i, tag)),
            Some(_) => {}
            None => {
                found.push((i, tag));
                let control =
                    ["tasks", "skill-usage", "notify", "memory-ops"].iter().any(|s| tag.eq_ignore_ascii_case(s));
                open = Some((c, n, control));
            }
        }
    }
    found
}

fn check_prefix(lines: &[&str], tags: &[(usize, &str)]) -> bool {
    let mut task_seen = false;
    for &(n, tag) in tags {
        if tag.eq_ignore_ascii_case("notify") || tag.eq_ignore_ascii_case("skill-usage") {
            return false;
        }
        if tag.eq_ignore_ascii_case("tasks") {
            let task = &lines[n + 1..];
            let Some(close) = task.iter().position(|s| s.trim() == CLOSE) else { return false };
            if task_seen || task[close + 1..].iter().any(|s| !s.trim().is_empty()) {
                return false;
            }
            task_seen = true;
        }
    }
    true
}

fn rejected_body(lines: &[&str], tags: &[(usize, &str)], name: &str) -> bool {
    let end = tags
        .iter()
        .find(|(_, tag)| ["tasks", "notify", "skill-usage"].iter().any(|s| tag.eq_ignore_ascii_case(s)))
        .map_or(lines.len(), |(n, _)| *n);
    let plain = lines[..end].join("\n");
    let Some(body) = format_reply(&plain, name) else { return true };
    let lower = body.to_ascii_lowercase();
    lower.strip_prefix("[pass:").is_some_and(|s| s.trim_start().starts_with("react") && s.trim_end().ends_with(']'))
}

/// 末尾の記憶が壊れていても本文・tasks は投稿できる。制御文だけの返答や相槌は投稿にも回さない。
pub fn separate(raw: &str, name: &str) -> (String, Result<Vec<Op>, Problem>) {
    if !raw.to_ascii_lowercase().contains("memory-ops") {
        return (raw.to_owned(), Ok(Vec::new()));
    }
    let text = raw.replace("\r\n", "\n");
    let tags = headers(&text);
    let mut markers = tags.iter().filter(|(_, s)| s.to_ascii_lowercase().starts_with("memory-ops"));
    let Some(&(start, _)) = markers.next() else {
        return (raw.to_owned(), Ok(Vec::new()));
    };
    let lines: Vec<_> = text.lines().collect();
    let earlier = &tags[..tags.partition_point(|(n, _)| *n < start)];
    if rejected_body(&lines[..start], earlier, name) {
        return (String::new(), Err(Problem::Format));
    }
    let prefix = lines[..start].join("\n");
    let prefix = prefix.trim_end();
    // 閉じ忘れや重複で境界が不明なら、最初の記憶より前だけを残す。
    if markers.next().is_some() || text.contains('\r') || !check_prefix(&lines[..start], earlier) {
        return (prefix.to_owned(), Err(Problem::Format));
    }
    let Some(close) = lines[start + 1..].iter().position(|s| s.trim() == CLOSE).map(|n| start + 1 + n) else {
        return (prefix.to_owned(), Err(Problem::Format));
    };
    let mut rest = prefix.to_owned();
    if close + 1 < lines.len() {
        rest.push('\n');
        rest.push_str(&lines[close + 1..].join("\n"));
    }
    let (without_skill, _) = skill_usage::declaration(&text);
    let head = desktop_notification::extract(&without_skill).map_or(without_skill.as_str(), |(s, _)| s);
    if start < 2
        || !lines[start - 1].trim().is_empty()
        || head.trim_end().lines().count() != start + 3
        || lines[start] != OPEN
        || close != start + 2
        || lines[close] != CLOSE
        || prefix.to_ascii_uppercase().contains("[PASS")
    {
        return (rest, Err(Problem::Format));
    }
    (rest, parse_ops(lines[start + 1]))
}
