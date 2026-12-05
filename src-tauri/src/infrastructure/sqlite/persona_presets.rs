//! One-time data update for the preset wording shipped with the new voice settings.

use std::borrow::Cow;
use std::collections::HashMap;

use guild_domain::voice::normalize_voice;
use rusqlite::{params, Connection, Row};
use serde::Deserialize;

use super::codec::{json_column, to_json};

#[derive(Deserialize)]
struct PresetText {
    id: String,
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
        let mut select = tx.prepare("SELECT id, personality, tone, voice_styles_json FROM agents")?;
        let mut rows = select.query([])?;
        let mut changes = Vec::new();
        while let Some(row) = rows.next()? {
            let personality = replacement(&personalities, &row.get::<_, String>(1)?);
            let tone = replacement(&tones, &row.get::<_, String>(2)?);
            if personality.is_some() || tone.is_some() {
                let tone_style = tone.and_then(|preset| match preset.id.as_str() {
                    "business" | "kuudere" => Some("iwkf"),
                    "teacher" => Some("xrsz"),
                    "gentle" => Some("oftg"),
                    _ => None,
                });
                let personality_style = personality.and_then(|preset| match preset.id.as_str() {
                    "efficient" | "kuudere" => Some("mivg"),
                    _ => None,
                });
                let (styles, intensity) = append_styles(row, [tone_style, personality_style])?;
                changes.push((row.get::<_, String>(0)?, personality, tone, styles, intensity));
            }
        }
        changes
    };
    {
        let mut update = tx.prepare(
            "UPDATE agents SET personality=coalesce(?2,personality), tone=coalesce(?3,tone),
             voice_styles_json=coalesce(?4,voice_styles_json),
             voice_mode=CASE WHEN ?4 IS NULL THEN voice_mode ELSE 'fixed' END,
             voice_intensity=coalesce(?5,voice_intensity) WHERE id=?1",
        )?;
        for (id, personality, tone, styles, intensity) in changes {
            update.execute(params![
                id,
                personality.map(|p| &p.replacement),
                tone.map(|p| &p.replacement),
                styles,
                intensity
            ])?;
        }
    }
    tx.commit()
}

fn append_styles(
    row: &Row<'_>,
    candidates: [Option<&str>; 2],
) -> rusqlite::Result<(Option<String>, Option<&'static str>)> {
    if candidates.iter().all(Option::is_none) {
        return Ok((None, None));
    }
    // As in VoiceSettings::from_stored, an array of the wrong type has no selected styles.
    let mut stored: Vec<String> = serde_json::from_value(json_column(row, 3)?).unwrap_or_default();
    let mut selected = normalize_voice(None, stored.clone()).styles;
    let existing_count = selected.len();
    // Normalization keeps the first structure and removes duplicates in selection order.
    selected.extend(candidates.into_iter().flatten().map(str::to_owned));
    let selected = normalize_voice(None, selected).styles;
    let added = &selected[existing_count..];
    if added.is_empty() {
        return Ok((None, None));
    }
    let intensity = stored.is_empty().then_some("weak");
    stored.extend_from_slice(added);
    Ok((Some(to_json(&stored)?), intensity))
}

fn by_original(texts: &[PresetText]) -> HashMap<Cow<'_, str>, &PresetText> {
    texts.iter().map(|text| (normalize(&text.original), text)).collect()
}

fn replacement<'a>(texts: &HashMap<Cow<'_, str>, &'a PresetText>, saved: &str) -> Option<&'a PresetText> {
    let target = *texts.get(&normalize(saved))?;
    (saved != target.replacement).then_some(target)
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
        let entries = [PresetText {
            id: "test".into(),
            original: "first line\nsecond line".into(),
            replacement: "updated".into(),
        }];
        let texts = by_original(&entries);
        for value in ["first line\nsecond line", "\tfirst line\r\nsecond line\r\n　", "first line\rsecond line"] {
            assert_eq!(replacement(&texts, value).map(|preset| preset.replacement.as_str()), Some("updated"));
        }
        for value in ["", " \r\n ", "First line\nsecond line", "first line \r\nsecond line", "updated"] {
            assert!(replacement(&texts, value).is_none());
        }
    }
}
