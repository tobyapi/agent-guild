//! 想起の候補を FTS5 と短語の一致で集め、BM25 ＋ 新しさ ＋ 重要度で順位を付ける。
//! BM25 の統計は、本人の global と当該 channel の同じ池（現役か氷室か）だけから求める。

use super::super::terms::{expression, frequent, terms, Terms};
use rusqlite::{params_from_iter, Connection};

pub(super) const DAY: i64 = 86_400_000;
const MAX_DF_RATIO: f64 = 0.075;

/// 探す池: 現役の記憶か、氷室に沈んだ記憶か
#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) enum Pool {
    Active,
    Archived,
}

impl Pool {
    fn clause(self) -> &'static str {
        match self {
            Self::Active => "c.archived_at IS NULL",
            Self::Archived => "c.archived_at IS NOT NULL",
        }
    }
}

pub(super) struct Candidate {
    pub id: i64,
    pub line: String,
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
    fn rank(&self, mut row: Candidate) -> Option<(f64, Candidate)> {
        // 可視の episode が40件未満でも、頻出語の判定には40件時の下限を使う。
        let cutoff = (MAX_DF_RATIO * self.size).max(3.0);
        row.hits.retain(|term, _| !frequent(term, &self.frequency, cutoff));
        if row.hits.is_empty() {
            return None;
        }
        Some((self.score(&row), row))
    }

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

pub(super) struct Search<'a> {
    pub agent: &'a str,
    pub channel: &'a str,
    pub words: &'a Terms,
    pub short: &'a [&'a str],
    pub now: i64,
}

/// 点数の高い順（同点は新しい ID が先）
pub(super) fn ranked(db: &Connection, search: &Search<'_>, pool: Pool) -> rusqlite::Result<Vec<(f64, Candidate)>> {
    let fts = expression(search.words);
    let mut args = vec![search.agent, search.channel];
    if !fts.is_empty() {
        args.push(&fts);
    }
    args.extend_from_slice(search.short);
    let mut stmt = db.prepare(&candidate_sql(!fts.is_empty(), search.short.len(), pool))?;
    let mut rows = stmt.query(params_from_iter(args))?;
    let mut matches = Vec::new();
    let mut frequency = Terms::new();
    while let Some(row) = rows.next()? {
        let body: String = row.get(2)?;
        let mut hits = terms(&body);
        hits.retain(|term, _| search.words.contains_key(term));
        for &term in search.short {
            let count = body.matches(term).count();
            if count > 0 {
                hits.insert(term.to_owned(), count as u32);
            }
        }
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
            age: (search.now.saturating_sub(row.get(3)?).max(0) / DAY) as f64,
            importance: row.get(4)?,
        });
    }
    if matches.is_empty() {
        return Ok(Vec::new());
    }
    let (size, average) = db.query_row(
        &format!(
            "SELECT count(*),avg(length(body)) FROM memory_cards c
             WHERE c.agent_id=?1 AND (c.channel_id IS NULL OR c.channel_id=?2) AND c.kind='episode' AND {}",
            pool.clause()
        ),
        [search.agent, search.channel],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let corpus = Corpus { size, average, frequency };
    let mut rows: Vec<_> = matches.into_iter().filter_map(|row| corpus.rank(row)).collect();
    rows.sort_by(|(a, x), (b, y)| b.total_cmp(a).then(y.id.cmp(&x.id)));
    Ok(rows)
}

// MATCH では2文字を引けない。短語があれば同じ可視範囲で instr と和集合を取る。
// SQL に挿入するのは固定の句だけ。長短の両方で当たっても行を重複させない。
fn candidate_sql(fts: bool, short: usize, pool: Pool) -> String {
    const SELECT: &str = "SELECT c.id,c.line,c.body,c.created_at,c.importance";
    let scope = format!(
        "WHERE c.agent_id=?1 AND (c.channel_id IS NULL OR c.channel_id=?2) AND c.kind='episode' AND {}",
        pool.clause()
    );
    if short == 0 {
        return format!(
            "{SELECT} FROM memory_search JOIN memory_cards c ON c.id=memory_search.rowid
                       {scope} AND memory_search MATCH ?3"
        );
    }
    let mut predicates = Vec::new();
    if fts {
        predicates.push("c.id IN (SELECT rowid FROM memory_search WHERE memory_search MATCH ?)");
    }
    predicates.extend(std::iter::repeat_n("instr(c.body,?)>0", short));
    format!("{SELECT} FROM memory_cards c {scope} AND ({})", predicates.join(" OR "))
}
