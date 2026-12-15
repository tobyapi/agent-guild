//! The fixture and grading rule were fixed before the first retrieval run.
use super::footer::Result;
use super::scenario::{add, commit, A};
use super::store::{Memory, Tokenizer};
use serde::Deserialize;

#[derive(Deserialize)]
struct Fixture {
    notes: Vec<String>,
    queries: Vec<(String, String, Option<i64>)>,
}

#[test]
fn japanese_recall() -> Result<()> {
    let fixture: Fixture = serde_json::from_str(include_str!("queries.json")).unwrap();
    assert_eq!((fixture.notes.len(), fixture.queries.len()), (14, 18));
    for tokenizer in [Tokenizer::Unicode61, Tokenizer::Trigram] {
        let mut db = Memory::new(tokenizer)?;
        for note in &fixture.notes {
            commit(&mut db, A, &[add("global", "episode", 3, note)])?;
        }
        let (mut positive, mut first, mut top3, mut false_hits) = (0, 0, 0, 0);
        println!("\nmode\tq\tgroup\texpected\treturned");
        for (index, (group, request, expected)) in fixture.queries.iter().enumerate() {
            let ids = db.recall(A, request)?.ids;
            assert!(ids.len() <= 3);
            if let Some(id) = expected {
                positive += 1;
                first += usize::from(ids.first() == Some(id));
                top3 += usize::from(ids.contains(id));
            } else {
                false_hits += usize::from(!ids.is_empty());
            }
            let label = expected.map_or_else(|| "-".to_owned(), |id| id.to_string());
            println!("{tokenizer:?}\t{}\t{group}\t{label}\t{ids:?}", index + 1);
        }
        let negative = fixture.queries.len() - positive;
        println!("{tokenizer:?} top1={first}/{positive} top3={top3}/{positive} false_hits={false_hits}/{negative}");
        assert_eq!((positive, negative), (16, 2));
        // Observed on the frozen fixture. Detect any drift on subsequent runs.
        let observed = match tokenizer {
            Tokenizer::Unicode61 => (3, 3, 0),
            Tokenizer::Trigram => (10, 10, 1),
        };
        assert_eq!((first, top3, false_hits), observed);
    }
    Ok(())
}
