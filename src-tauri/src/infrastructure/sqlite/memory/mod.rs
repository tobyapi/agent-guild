//! 投稿のトランザクション内で、失敗した記憶操作だけを一括で取り消す。
mod recall;
mod terms;
pub(super) use recall::recall;

use guild_domain::author::Author;
use guild_domain::memory::{Kind, Op, Problem, Scope, CORE_CHARS};
use guild_domain::message::{MessageKind, NewMessage};
use rusqlite::{params, Connection, OptionalExtension, Transaction};

pub(super) fn apply(
    tx: &mut Transaction<'_>,
    message: &NewMessage,
    ops: &[Op],
) -> rusqlite::Result<Result<bool, Problem>> {
    if ops.is_empty() {
        return Ok(Ok(false));
    }
    if !matches!(message.author_id, Author::Agent(_))
        || !matches!(message.kind, MessageKind::Chat | MessageKind::Autonomous)
    {
        return Ok(Err(Problem::Denied));
    }
    let mut point = tx.savepoint()?;
    let result = update(&point, message, ops);
    if result.is_err() {
        // rollback() は ROLLBACK TO。RELEASE まで明示し、失敗すれば外側を確定しない。
        point.rollback()?;
    }
    point.commit()?;
    Ok(result)
}

fn storage(_: rusqlite::Error) -> Problem {
    Problem::Storage
}

fn update(db: &Connection, message: &NewMessage, ops: &[Op]) -> Result<bool, Problem> {
    let last: i64 = db.query_row("SELECT coalesce(max(id),0) FROM memory_cards", [], |r| r.get(0)).map_err(storage)?;
    let mut global = false;
    for (index, op) in (0_i64..).zip(ops) {
        let (card, body) = match op {
            Op::Add { scope, kind, importance, body } => (
                Card {
                    channel: (*scope == Scope::Channel).then(|| message.channel_id.as_str().to_owned()),
                    kind: match kind {
                        Kind::Core => "core",
                        Kind::Episode => "episode",
                    }
                    .to_owned(),
                    importance: *importance,
                },
                body,
            ),
            Op::Supersede { id, body } => (retire(db, message, *id, last)?, body),
            Op::Forget { id } => {
                global |= retire(db, message, *id, last)?.channel.is_none();
                continue;
            }
        };
        global |= card.channel.is_none();
        db.execute(
            "INSERT INTO memory_cards(agent_id,channel_id,kind,importance,body,created_at,source_message_id,op_index)
             VALUES(?,?,?,?,?,?,?,?)",
            params![
                message.author_id.as_str(),
                card.channel,
                card.kind,
                card.importance,
                body,
                message.created_at,
                message.id.as_str(),
                index
            ],
        )
        .map_err(storage)?;
    }
    ensure_budget(db, message.author_id.as_str())?;
    Ok(global)
}

struct Card {
    channel: Option<String>,
    kind: String,
    importance: u8,
}

fn retire(db: &Connection, message: &NewMessage, id: i64, last: i64) -> Result<Card, Problem> {
    db.query_row(
        "DELETE FROM memory_cards WHERE id=?1 AND id<=?2 AND agent_id=?3 AND (channel_id IS NULL OR channel_id=?4)
         RETURNING channel_id,kind,importance",
        params![id, last, message.author_id.as_str(), message.channel_id.as_str()],
        |r| Ok(Card { channel: r.get(0)?, kind: r.get(1)?, importance: r.get(2)? }),
    )
    .optional()
    .map_err(storage)?
    .ok_or(Problem::Missing)
}

fn ensure_budget(db: &Connection, agent: &str) -> Result<(), Problem> {
    let widest: i64 = db
        .query_row(
            "WITH sizes AS (
           SELECT channel_id, sum(length(line)) AS n FROM memory_cards
           WHERE agent_id=?1 AND kind='core' GROUP BY channel_id
         )
         SELECT coalesce(max(n) FILTER (WHERE channel_id IS NULL),0)
              + coalesce(max(n) FILTER (WHERE channel_id IS NOT NULL),0) FROM sizes",
            [agent],
            |row| row.get(0),
        )
        .map_err(storage)?;
    if widest > CORE_CHARS as i64 {
        return Err(Problem::Full);
    }
    Ok(())
}

pub(super) fn generated(db: &Connection, agent: &str) -> rusqlite::Result<String> {
    db.query_row(
        "SELECT coalesce(group_concat(line,'' ORDER BY id),'') FROM memory_cards WHERE agent_id=?1 AND channel_id IS NULL",
        [agent],|row|row.get(0))
}
