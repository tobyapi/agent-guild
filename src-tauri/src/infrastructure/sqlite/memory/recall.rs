//! ターンの始めの想起（0トークン）: 刻印は常に、エピソードは話題に関係する上位だけ、黒板はチャンネルの全員に渡す。
//! FTS5 は候補抽出専用。氷室の記憶は、現役だけでは枠が余り、話題に強く当たったときだけ浮かび上がらせる。
mod candidates;
#[cfg(test)]
mod measure;

use super::terms::{pairs, terms};
#[cfg(test)]
use candidates::DAY;
use candidates::{ranked, Candidate, Pool, Search};
use guild_domain::memory::{Recall, EPISODE_CHARS};
use rusqlite::{params_from_iter, Connection};

/// 1回に渡すエピソードの件数
const EPISODES: usize = 3;
/// 氷室から浮かび上がらせる点数の下限（話題の語にはっきり当たったものだけ）
const RESURFACE_SCORE: f64 = 0.40;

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
    let board = db.query_row(
        "SELECT coalesce(group_concat(line,'' ORDER BY id),'') FROM memory_cards WHERE kind='board' AND channel_id=?1",
        [channel],
        |row| row.get(0),
    )?;
    let mut result = Recall { core, board, ..Default::default() };
    let query = query.chars().take(256).collect::<String>();
    let words = terms(&query);
    let short = pairs(&query);
    if words.is_empty() && short.is_empty() {
        return Ok(result);
    }
    let search = Search { agent, channel, words: &words, short: &short, now };
    let mut picked = Picked::default();
    for (_, row) in ranked(db, &search, Pool::Active)? {
        picked.take(row);
    }
    if picked.ids.len() < EPISODES {
        for (score, row) in ranked(db, &search, Pool::Archived)? {
            if score >= RESURFACE_SCORE {
                picked.take(row);
            }
        }
    }
    mark(db, &picked.ids, now)?;
    result.episodes = picked.lines;
    Ok(result)
}

/// 枠（件数と字数）に収まるものを、点数の高い順に取る
#[derive(Default)]
struct Picked {
    ids: Vec<i64>,
    lines: String,
    chars: usize,
}

impl Picked {
    fn take(&mut self, row: Candidate) {
        let size = row.line.chars().count();
        if self.ids.len() < EPISODES && self.chars + size <= EPISODE_CHARS {
            self.lines.push_str(&row.line);
            self.chars += size;
            self.ids.push(row.id);
        }
    }
}

/// 想起した記憶は、回数と時刻を更新して忘れにくくする（氷室のものは現役へ戻す）
fn mark(db: &Connection, ids: &[i64], now: i64) -> rusqlite::Result<()> {
    if ids.is_empty() {
        return Ok(());
    }
    let places = vec!["?"; ids.len()].join(",");
    let sql = format!(
        "UPDATE memory_cards SET recall_count=recall_count+1,last_recalled_at=?,archived_at=NULL WHERE id IN ({places})"
    );
    db.execute(&sql, params_from_iter(std::iter::once(now).chain(ids.iter().copied()))).map(|_| ())
}
