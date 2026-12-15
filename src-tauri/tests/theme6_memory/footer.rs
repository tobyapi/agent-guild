//! Final replies only. A rejected footer must never be forwarded for publication.
use guild_domain::{conversation::format_reply, desktop_notification, skill_usage};
use serde::Deserialize;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum Error {
    #[error("ambiguous final reply or invalid memory-ops")]
    Invalid,
    #[error("unknown or inaccessible memory")]
    Missing,
    #[error("core budget would be exceeded")]
    Full,
    #[error(transparent)]
    Sql(#[from] rusqlite::Error),
}

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Scope {
    Global,
    Channel,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Core,
    Episode,
}

#[derive(Debug, Deserialize, PartialEq)]
#[serde(tag = "op", rename_all = "UPPERCASE", deny_unknown_fields)]
pub enum Op {
    Add { scope: Scope, kind: Kind, importance: u8, body: String },
    Supersede { id: i64, body: String },
    Forget { id: i64 },
}

impl Op {
    fn valid(&self) -> bool {
        let note = |s: &str| {
            (1..=300).contains(&s.chars().count())
                && s.trim() == s
                && !s.chars().any(|c| c.is_control() || matches!(c, '\u{2028}' | '\u{2029}'))
        };
        match self {
            Self::Add { importance, body, .. } => (1..=5).contains(importance) && note(body),
            Self::Supersede { id, body } => *id > 0 && note(body),
            Self::Forget { id } => *id > 0,
        }
    }
}

const OPEN: &str = "```memory-ops";
const CLOSE: &str = "```";

// Only top-level fences can be controls. Ignore examples inside longer fences.
fn headers(raw: &str) -> Vec<(usize, &str)> {
    let mut open = None;
    let mut found = Vec::new();
    for (i, line) in raw.lines().enumerate() {
        let line = line.trim_start();
        let Some(c @ ('`' | '~')) = line.chars().next() else { continue };
        let n = line.chars().take_while(|&ch| ch == c).count();
        if n < 3 {
            continue;
        }
        let tag = line[n..].trim();
        match open {
            Some((marker, len)) if c == marker && n >= len && tag.is_empty() => open = None,
            Some(_) => {}
            None => {
                found.push((i, tag));
                open = Some((c, n));
            }
        }
    }
    found
}

// Validate optional siblings with the existing domain decoders. The host still owns
// role checks, routing and publication. Return all non-memory blocks to it.
pub fn extract(raw: &str, name: &str) -> Result<(String, Vec<Op>)> {
    let text = raw.replace("\r\n", "\n");
    let tags = headers(&text);
    let mut markers = tags.iter().filter(|(_, s)| s.to_ascii_lowercase().starts_with("memory-ops"));
    let Some(&(start, _)) = markers.next() else {
        return Ok((raw.to_owned(), Vec::new()));
    };
    if markers.next().is_some() || text.contains('\r') {
        return Err(Error::Invalid);
    }

    let (without_skill, _) = skill_usage::declaration(&text);
    let head = desktop_notification::extract(&without_skill).map_or(without_skill.as_str(), |(s, _)| s);
    let mut lines: Vec<_> = text.lines().collect();
    if start < 2
        || !lines[start - 1].trim().is_empty()
        || head.trim_end().lines().count() != start + 3
        || lines[start] != OPEN
        || lines[start + 2] != CLOSE
    {
        return Err(Error::Invalid);
    }
    let before = &tags.iter().copied().take_while(|(n, _)| *n < start).collect::<Vec<_>>();
    if before.iter().any(|(_, t)| t.eq_ignore_ascii_case("notify") || t.eq_ignore_ascii_case("skill-usage")) {
        return Err(Error::Invalid);
    }
    let mut tasks = before.iter().filter(|(_, s)| s.eq_ignore_ascii_case("tasks"));
    let body_end = tasks.next().map_or(start, |(i, _)| *i);
    let body = lines[..body_end].join("\n");
    if tasks.next().is_some() || body.to_ascii_uppercase().contains("[PASS") || format_reply(&body, name).is_none() {
        return Err(Error::Invalid);
    }

    let json = lines[start + 1];
    if json.len() > 16_384 {
        return Err(Error::Invalid);
    }
    let ops: Vec<Op> = serde_json::from_str(json).map_err(|_| Error::Invalid)?;
    if !(1..=8).contains(&ops.len()) || !ops.iter().all(Op::valid) {
        return Err(Error::Invalid);
    }
    lines.drain(start - 1..start + 3);
    Ok((lines.join("\n"), ops))
}
