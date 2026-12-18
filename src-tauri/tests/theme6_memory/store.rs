//! Ephemeral, one host connection. All writes go through an accepted final reply.
use super::footer::{extract, Error, Kind, Op, Result, Scope};
use rusqlite::{params, Connection, OptionalExtension, Transaction};

pub const CORE: usize = 1200;
pub const EPISODES: usize = 1800;

#[derive(Clone, Copy, Debug)]
pub enum Tokenizer {
    Unicode61,
    Trigram,
}

#[derive(Clone, Copy)]
pub struct Context<'a> {
    pub agent: &'a str,
    pub channel: &'a str,
    pub day: i64,
}

pub struct Memory(pub(super) Connection);

impl Memory {
    pub fn new(tokenizer: Tokenizer) -> Result<Self> {
        let db = Connection::open_in_memory()?;
        let tokenizer = match tokenizer {
            Tokenizer::Unicode61 => "unicode61",
            Tokenizer::Trigram => "trigram",
        };
        db.execute_batch(&format!(
            "CREATE TABLE cards(
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               agent TEXT NOT NULL,
               channel TEXT,
               kind TEXT NOT NULL CHECK(kind IN ('core','episode')),
               importance INTEGER NOT NULL CHECK(importance BETWEEN 1 AND 5),
               body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 300),
               created_day INTEGER NOT NULL,
               line TEXT GENERATED ALWAYS AS (json_array(id,body) || char(10)) VIRTUAL
             ) STRICT;
             CREATE INDEX visible ON cards(agent,kind,channel);
             CREATE VIRTUAL TABLE search USING fts5(body, tokenize='{tokenizer}');
             CREATE TRIGGER index_episode AFTER INSERT ON cards WHEN new.kind='episode' BEGIN
               INSERT INTO search(rowid,body) VALUES(new.id,new.body);
             END;
             CREATE TRIGGER unindex_episode AFTER DELETE ON cards WHEN old.kind='episode' BEGIN
               DELETE FROM search WHERE rowid=old.id;
             END;"
        ))?;
        Ok(Self(db))
    }

    pub fn accept(&mut self, ctx: Context<'_>, name: &str, raw: &str) -> Result<String> {
        let (rest, ops) = extract(raw, name)?;
        if ops.is_empty() {
            return Ok(rest);
        }
        let tx = self.0.transaction()?;
        let last: i64 = tx.query_row("SELECT coalesce(max(id),0) FROM cards", [], |r| r.get(0))?;
        for op in ops {
            match op {
                Op::Add { scope, kind, importance, body, .. } => {
                    let channel = (scope == Scope::Channel).then_some(ctx.channel);
                    // この比較用の模型は、刻印とエピソードだけを扱う（黒板と MERGE は本体の試験で確かめる）
                    let kind = match kind {
                        Kind::Core => "core",
                        Kind::Episode => "episode",
                        Kind::Board => return Err(Error::Invalid),
                    };
                    insert(&tx, ctx, channel, kind, importance, &body)?;
                }
                Op::Supersede { id, body } => {
                    let (channel, kind, importance) = retire(&tx, ctx, id, last)?;
                    insert(&tx, ctx, channel.as_deref(), &kind, importance, &body)?;
                }
                Op::Forget { id } => {
                    retire(&tx, ctx, id, last)?;
                }
                Op::Merge { .. } => return Err(Error::Invalid),
            }
        }
        // A global pin must also fit in the channel with the most local pins.
        let widest: i64 = tx.query_row(
            "WITH sizes AS (
               SELECT channel, sum(length(line)) AS n FROM cards
               WHERE agent=?1 AND kind='core' GROUP BY channel
             )
             SELECT coalesce(max(n) FILTER (WHERE channel IS NULL),0)
                  + coalesce(max(n) FILTER (WHERE channel IS NOT NULL),0) FROM sizes",
            [ctx.agent],
            |row| row.get(0),
        )?;
        if widest > CORE as i64 {
            return Err(Error::Full);
        }
        tx.commit()?;
        Ok(rest)
    }
}

fn insert(
    tx: &Transaction<'_>,
    ctx: Context<'_>,
    channel: Option<&str>,
    kind: &str,
    importance: u8,
    body: &str,
) -> Result<()> {
    tx.execute(
        "INSERT INTO cards(agent,channel,kind,importance,body,created_day) VALUES(?,?,?,?,?,?)",
        params![ctx.agent, channel, kind, importance, body, ctx.day],
    )?;
    Ok(())
}

// A stale, foreign or guessed in-batch ID must fail the entire transaction.
fn retire(tx: &Transaction<'_>, ctx: Context<'_>, id: i64, last: i64) -> Result<(Option<String>, String, u8)> {
    tx.query_row(
        "DELETE FROM cards WHERE id=?1 AND id<=?2 AND agent=?3 AND (channel IS NULL OR channel=?4)
         RETURNING channel,kind,importance",
        params![id, last, ctx.agent, ctx.channel],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )
    .optional()?
    .ok_or(Error::Missing)
}
