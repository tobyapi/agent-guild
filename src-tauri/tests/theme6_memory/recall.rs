use super::footer::Result;
use super::store::{Context, Memory, EPISODES};
use rusqlite::params;
use std::collections::BTreeSet;

// Identical terms for both tokenizers. Neither shell commands nor FTS operators
// are part of the input language.
fn terms(query: &str) -> String {
    let text: String = query.chars().take(256).collect();
    let mut words = BTreeSet::new();
    for word in text.split(|c: char| !c.is_alphanumeric()).filter(|s| !s.is_empty()) {
        words.insert(word.to_owned());
        let chars: Vec<char> = word.chars().collect();
        for tri in chars.windows(3) {
            words.insert(tri.iter().collect());
        }
    }
    words.into_iter().map(|s| format!("\"{s}\"")).collect::<Vec<_>>().join(" OR ")
}

struct Candidate {
    id: i64,
    line: String,
    relevance: f64,
    age: f64,
    importance: f64,
}

impl Candidate {
    fn score(&self, best: f64) -> f64 {
        0.70 * self.relevance / best + 0.20 * 30.0 / (30.0 + self.age) + 0.10 * self.importance / 5.0
    }
}

#[derive(Debug, Default, PartialEq)]
pub struct Prompt {
    pub core: String,
    pub episodes: String,
    pub ids: Vec<i64>,
}

impl Memory {
    pub fn recall(&self, ctx: Context<'_>, query: &str) -> Result<Prompt> {
        self.with_budget(ctx, query, EPISODES)
    }

    pub fn with_budget(&self, ctx: Context<'_>, query: &str, mut remaining: usize) -> Result<Prompt> {
        let mut prompt = Prompt::default();
        let mut pins = self.0.prepare(
            "SELECT line FROM cards WHERE agent=?1 AND (channel IS NULL OR channel=?2) AND kind='core' ORDER BY id",
        )?;
        for line in pins.query_map([ctx.agent, ctx.channel], |r| r.get::<_, String>(0))? {
            prompt.core.push_str(&line?);
        }
        let expr = terms(query);
        if expr.is_empty() {
            return Ok(prompt);
        }

        let mut stmt = self.0.prepare(
            "SELECT c.id,c.line,-bm25(search),max(0,?3-c.created_day),c.importance
             FROM search JOIN cards c ON c.id=search.rowid
             WHERE c.agent=?1 AND (c.channel IS NULL OR c.channel=?2)
               AND c.kind='episode' AND search MATCH ?4",
        )?;
        let mut rows = stmt
            .query_map(params![ctx.agent, ctx.channel, ctx.day, expr], |row| {
                Ok(Candidate {
                    id: row.get(0)?,
                    line: row.get(1)?,
                    relevance: row.get(2)?,
                    age: row.get(3)?,
                    importance: row.get(4)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let best = rows.iter().map(|c| c.relevance).fold(f64::MIN_POSITIVE, f64::max);
        rows.sort_by(|a, b| b.score(best).total_cmp(&a.score(best)).then(b.id.cmp(&a.id)));
        for row in rows {
            let size = row.line.chars().count();
            if size <= remaining {
                prompt.episodes.push_str(&row.line);
                prompt.ids.push(row.id);
                remaining -= size;
                if prompt.ids.len() == 3 {
                    break;
                }
            }
        }
        Ok(prompt)
    }
}
