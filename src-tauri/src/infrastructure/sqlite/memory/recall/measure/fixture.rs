use crate::infrastructure::sqlite::{schema, tests, Database};
use rusqlite::params;
use serde::Deserialize;
use std::{collections::HashSet, sync::Arc};

pub(super) const NOW: i64 = 1_800_000_000_000;

#[derive(Deserialize)]
pub(super) struct Data {
    pub cards: Vec<Card>,
    pub queries: Vec<Query>,
}

#[derive(Deserialize)]
pub(super) struct Card {
    pub id: String,
    agent: String,
    channel: Option<String>,
    kind: String,
    pub body: String,
    importance: u8,
    age_days: i64,
}

#[derive(Deserialize)]
pub(super) struct Query {
    pub id: String,
    pub agent: String,
    pub channel: String,
    pub text: String,
    pub expect: Vec<String>,
    pub category: String,
}

impl Card {
    fn validate(&self) {
        assert!(matches!(self.agent.as_str(), "A" | "B"));
        assert!(matches!(self.channel.as_deref(), None | Some("ch1" | "ch2")));
        assert_eq!(self.kind, "episode");
        assert!((1..=5).contains(&self.importance) && (0..=NOW / super::super::DAY).contains(&self.age_days));
        assert!((1..=300).contains(&self.body.chars().count()));
        assert!(self.body.trim() == self.body && !self.body.contains(['\r', '\n', '\0']));
    }

    pub fn visible(&self, q: &Query) -> bool {
        self.agent == q.agent && self.channel.as_ref().is_none_or(|ch| ch == &q.channel)
    }
}

impl Data {
    pub fn read(text: &str) -> Self {
        let data: Self = serde_json::from_str(text.trim_start_matches('\u{feff}')).unwrap();
        let mut ids = HashSet::new();
        for c in &data.cards {
            assert!(ids.insert(&c.id) && !c.id.is_empty());
            c.validate();
        }
        ids.clear();
        assert!(!data.queries.is_empty());
        for q in &data.queries {
            assert!(ids.insert(&q.id) && !q.id.is_empty() && !q.text.trim().is_empty());
            assert!(matches!(q.agent.as_str(), "A" | "B") && matches!(q.channel.as_str(), "ch1" | "ch2"));
            assert!(super::CATEGORIES.contains(&q.category.as_str()));
            assert_eq!(q.expect.is_empty(), q.category.starts_with("neg_"));
            assert!(q.expect.len() <= 2 && (q.expect.len() != 2 || q.expect[0] != q.expect[1]));
            for id in &q.expect {
                assert!(data.cards.iter().any(|c| &c.id == id && c.visible(q)));
            }
        }
        data
    }

    pub fn database(&self, speed: bool) -> Arc<Database> {
        let db = tests::memory();
        for id in ["A", "B"] {
            tests::saved_agent(&db, id, id, 1);
        }
        db.with(|conn| {
            assert_eq!(schema::structure(conn)?, 0xb373f098c161deeb);
            assert_eq!(conn.pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))?, 12);
            conn.execute_batch(
                "INSERT INTO channels VALUES('ch1','One','','',1,0,NULL,0),('ch2','Two','','',1,0,NULL,0)",
            )?;
            let tx = conn.unchecked_transaction()?;
            let cards = self.cards.iter().filter(|c| !speed || c.visible(&self.queries[0]));
            let count = if speed { 1000 } else { self.cards.len() };
            for (i, c) in cards.cycle().take(count).enumerate() {
                let body = if speed { format!("{} 第{}回。", c.body, i + 1) } else { c.body.clone() };
                tx.execute(
                    "INSERT INTO memory_cards(id,agent_id,channel_id,kind,importance,body,created_at,op_index)
                            VALUES(?,?,?,'episode',?,?,?,0)",
                    params![i as i64 + 1, c.agent, c.channel, c.importance, body, NOW - c.age_days * super::super::DAY],
                )?;
            }
            assert_eq!(tx.query_row("SELECT count(*) FROM memory_search", [], |r| r.get::<_, i64>(0))?, count as i64);
            tx.commit()
        })
        .unwrap();
        db
    }
}
