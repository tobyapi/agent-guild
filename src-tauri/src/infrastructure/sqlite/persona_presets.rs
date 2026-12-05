//! One-time data update for the preset wording shipped with the new voice settings.

use std::borrow::Cow;
use std::collections::HashMap;

use rusqlite::{params, Connection};
use serde::Deserialize;

#[derive(Deserialize)]
struct PresetText {
    original: String,
    replacement: String,
}

#[derive(Deserialize)]
struct PresetTexts {
    personalities: Vec<PresetText>,
    tones: Vec<PresetText>,
}

const WORDING: &str = include_str!("persona-presets-refresh.json");

pub(super) fn refresh(conn: &Connection) -> rusqlite::Result<()> {
    // The folder marker is published after this transaction. A retry after an
    // interrupted startup sees either the old rows or the completed replacements.
    conn.pragma_update(None, "synchronous", "FULL")?;
    let result = refresh_in_transaction(conn);
    result.and(conn.pragma_update(None, "synchronous", "NORMAL"))
}

fn refresh_in_transaction(conn: &Connection) -> rusqlite::Result<()> {
    let texts: PresetTexts =
        serde_json::from_str(WORDING).map_err(|error| rusqlite::Error::ToSqlConversionFailure(Box::new(error)))?;
    let personalities = by_original(&texts.personalities);
    let tones = by_original(&texts.tones);
    let tx = conn.unchecked_transaction()?;
    let changes = {
        let mut select = tx.prepare("SELECT id, personality, tone FROM agents")?;
        let mut rows = select.query([])?;
        let mut changes = Vec::new();
        while let Some(row) = rows.next()? {
            let personality = replacement(&personalities, &row.get::<_, String>(1)?);
            let tone = replacement(&tones, &row.get::<_, String>(2)?);
            if personality.is_some() || tone.is_some() {
                changes.push((row.get::<_, String>(0)?, personality, tone));
            }
        }
        changes
    };
    {
        let mut update =
            tx.prepare("UPDATE agents SET personality=coalesce(?2,personality), tone=coalesce(?3,tone) WHERE id=?1")?;
        for (id, personality, tone) in changes {
            update.execute(params![id, personality, tone])?;
        }
    }
    tx.commit()
}

fn by_original(texts: &[PresetText]) -> HashMap<Cow<'_, str>, &str> {
    texts.iter().map(|text| (normalize(&text.original), text.replacement.as_str())).collect()
}

fn replacement<'a>(texts: &HashMap<Cow<'_, str>, &'a str>, saved: &str) -> Option<&'a str> {
    let target = *texts.get(&normalize(saved))?;
    (saved != target).then_some(target)
}

fn normalize(text: &str) -> Cow<'_, str> {
    let text = text.trim();
    if text.contains('\r') {
        Cow::Owned(text.replace("\r\n", "\n").replace('\r', "\n"))
    } else {
        Cow::Borrowed(text)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matching_accepts_outer_whitespace_and_line_endings_only() {
        let entries = [PresetText { original: "first line\nsecond line".into(), replacement: "updated".into() }];
        let texts = by_original(&entries);
        for value in ["first line\nsecond line", "\tfirst line\r\nsecond line\r\n　", "first line\rsecond line"] {
            assert_eq!(replacement(&texts, value), Some("updated"));
        }
        for value in ["", " \r\n ", "First line\nsecond line", "first line \r\nsecond line", "updated"] {
            assert_eq!(replacement(&texts, value), None);
        }
    }
}
