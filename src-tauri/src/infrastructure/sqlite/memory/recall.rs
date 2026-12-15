//! FTS5 は候補抽出専用。BM25 の統計は本人の global と当該 channel だけから求める。
use super::terms::{expression, terms, Terms};
use guild_domain::memory::{Recall, EPISODE_CHARS};
use rusqlite::{params, Connection};

const DAY: i64 = 86_400_000;

struct Candidate {
    id: i64,
    line: String,
    hits: Terms,
    length: f64,
    age: f64,
    importance: f64,
}

struct Corpus {
    size: f64,
    average: f64,
    frequency: Terms,
}

impl Corpus {
    fn score(&self, row: &Candidate) -> f64 {
        let k = 1.2 * (0.25 + 0.75 * row.length / self.average);
        let mut bm25 = 0.0;
        for (term, &count) in &row.hits {
            let df = f64::from(self.frequency[term]);
            let idf = ((self.size + 1.0) / (df + 0.5)).ln();
            let tf = f64::from(count);
            bm25 += idf * tf * 2.2 / (tf + k);
        }
        // 固定の飽和関数。一件でも無条件に満点にはしない。
        0.70 * bm25 / (1.0 + bm25) + 0.20 * 30.0 / (30.0 + row.age) + 0.10 * row.importance / 5.0
    }
}

pub(in crate::infrastructure::sqlite) fn recall(
    db: &Connection,
    agent: &str,
    channel: &str,
    query: &str,
    now: i64,
) -> rusqlite::Result<Recall> {
    let core = db.query_row(
        "SELECT coalesce(group_concat(line,'' ORDER BY id),'') FROM memory_cards
         WHERE agent_id=?1 AND (channel_id IS NULL OR channel_id=?2) AND kind='core'",
        [agent, channel],
        |row| row.get(0),
    )?;
    let mut result = Recall { core, ..Default::default() };
    let words = terms(&query.chars().take(256).collect::<String>());
    if words.is_empty() {
        return Ok(result);
    }
    let mut rows = ranked(db, agent, channel, &words, now)?;
    rows.sort_by(|(a, x), (b, y)| b.total_cmp(a).then(y.id.cmp(&x.id)));
    let mut left = EPISODE_CHARS;
    let mut used = 0;
    for (_, row) in rows {
        let size = row.line.chars().count();
        if size <= left {
            result.episodes.push_str(&row.line);
            left -= size;
            used += 1;
            if used == 3 {
                break;
            }
        }
    }
    Ok(result)
}

fn ranked(
    db: &Connection,
    agent: &str,
    channel: &str,
    words: &Terms,
    now: i64,
) -> rusqlite::Result<Vec<(f64, Candidate)>> {
    let mut stmt = db.prepare(
        "SELECT c.id,c.line,c.body,c.created_at,c.importance
         FROM memory_search JOIN memory_cards c ON c.id=memory_search.rowid
         WHERE c.agent_id=?1 AND (c.channel_id IS NULL OR c.channel_id=?2)
           AND c.kind='episode' AND memory_search MATCH ?3",
    )?;
    let mut rows = stmt.query(params![agent, channel, expression(words)])?;
    let mut matches = Vec::new();
    let mut frequency = Terms::new();
    while let Some(row) = rows.next()? {
        let body: String = row.get(2)?;
        let mut hits = terms(&body);
        hits.retain(|term, _| words.contains_key(term));
        if hits.is_empty() {
            continue;
        }
        for term in hits.keys() {
            *frequency.entry(term.clone()).or_default() += 1;
        }
        matches.push(Candidate {
            id: row.get(0)?,
            line: row.get(1)?,
            hits,
            length: body.chars().count() as f64,
            age: (now.saturating_sub(row.get(3)?).max(0) / DAY) as f64,
            importance: row.get(4)?,
        });
    }
    if matches.is_empty() {
        return Ok(Vec::new());
    }
    let (size, average) = db.query_row(
        "SELECT count(*),avg(length(body)) FROM memory_cards
         WHERE agent_id=?1 AND (channel_id IS NULL OR channel_id=?2) AND kind='episode'",
        [agent, channel],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let corpus = Corpus { size, average, frequency };
    Ok(matches.into_iter().map(|row| (corpus.score(&row), row)).collect())
}
