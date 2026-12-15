use super::footer::{Error, Result};
use super::store::{Context, Memory, Tokenizer, CORE};
use serde_json::{json, Value};

pub const A: Context<'static> = Context { agent: "mock", channel: "a", day: 1 };
const B: Context<'static> = Context { channel: "b", ..A };
const OTHER: Context<'static> = Context { agent: "other", ..A };

pub fn add(scope: &str, kind: &str, importance: u8, body: &str) -> Value {
    json!({"op":"ADD","scope":scope,"kind":kind,"importance":importance,"body":body})
}

fn replace(id: i64, body: &str) -> Value {
    json!({"op":"SUPERSEDE","id":id,"body":body})
}

fn forget(id: i64) -> Value {
    json!({"op":"FORGET","id":id})
}

pub fn commit(db: &mut Memory, ctx: Context<'_>, ops: &[Value]) -> Result<()> {
    let text = format!("記録したよ。\n\n```memory-ops\n{}\n```", json!(ops));
    assert_eq!(db.accept(ctx, "bot", &text)?, "記録したよ。");
    Ok(())
}

fn index_count(db: &Memory, term: &str) -> rusqlite::Result<i64> {
    db.0.query_row("SELECT count(*) FROM search WHERE search MATCH ?", [term], |r| r.get(0))
}

#[test]
fn three_conversations_and_forgetting() -> Result<()> {
    let mut db = Memory::new(Tokenizer::Trigram)?;
    let old = "読書記録は箇条書きにする。";
    let new = "読書記録は表形式にする。";
    let local = "読書記録の下書きは青い表紙。";
    let core = "敬称はさん付け。";
    commit(&mut db, A, &[add("global", "episode", 4, old), add("global", "core", 5, core)])?;
    commit(&mut db, B, &[add("channel", "episode", 5, local)])?;
    let request = "先月の読書記録をまとめて";
    let day2 = Context { day: 2, ..A };
    let before = db.recall(day2, request)?;
    assert_eq!(before.ids, [1]);
    assert!(before.episodes.contains(old));
    assert!(before.core.contains(core));
    assert!(!before.episodes.contains(local));
    assert!(db.recall(B, request)?.episodes.contains(local));
    println!("conversation 2 {before:?}");

    let day3 = Context { day: 3, ..A };
    commit(&mut db, day3, &[replace(1, new)])?;
    let after = db.recall(day3, request)?;
    assert_eq!(after.ids, [4]);
    assert!(after.episodes.contains(new));
    assert!(!after.episodes.contains(old));
    assert_eq!(before.core, after.core);
    assert_eq!(index_count(&db, "箇条書き")?, 0);
    assert!(db.recall(B, request)?.episodes.contains(new));
    println!("conversation 3 {after:?}");

    check_forget(&mut db, day3, request, &before.core)
}

fn check_forget(db: &mut Memory, day3: Context<'_>, request: &str, core: &str) -> Result<()> {
    commit(db, day3, &[forget(4)])?;
    let gone = db.recall(day3, request)?;
    assert!(gone.episodes.is_empty());
    assert_eq!(core, gone.core);
    assert_eq!(index_count(db, "表形式")?, 0);
    assert_eq!(db.recall(B, request)?.ids, [3]);
    println!("after FORGET {gone:?}");
    Ok(())
}

#[test]
fn scope_stale_ids_and_failed_batches() -> Result<()> {
    let mut db = Memory::new(Tokenizer::Trigram)?;
    let old = add("channel", "episode", 3, "会議資料は赤字。");
    commit(&mut db, A, &[old.clone(), add("channel", "core", 3, "標準は赤字。")])?;
    let before = db.recall(A, "会議資料")?;
    check_foreign_ids(&mut db)?;
    rollback_and_replace(db, before, old)
}

fn check_foreign_ids(db: &mut Memory) -> Result<()> {
    for ctx in [B, OTHER] {
        assert_eq!(db.recall(ctx, "会議資料")?, Default::default());
        assert!(matches!(commit(db, ctx, &[forget(1)]), Err(Error::Missing)));
        assert!(matches!(commit(db, ctx, &[replace(2, "非公開")]), Err(Error::Missing)));
    }
    Ok(())
}

fn rollback_and_replace(mut db: Memory, before: super::recall::Prompt, old: Value) -> Result<()> {
    for ops in [vec![replace(1, "会議資料は白紙。"), forget(1)], vec![old, forget(3)], vec![forget(2), forget(99)]]
    {
        assert!(matches!(commit(&mut db, A, &ops), Err(Error::Missing)));
        assert_eq!(db.recall(A, "会議資料")?, before);
        assert_eq!(index_count(&db, "会議資料")?, 1);
    }
    commit(&mut db, A, &[replace(1, "会議資料は黒字。"), replace(2, "標準は黒字。")])?;
    assert!(matches!(commit(&mut db, A, &[forget(1)]), Err(Error::Missing)));
    assert_eq!(db.recall(B, "会議資料")?, Default::default());
    let after = db.recall(A, "会議資料")?;
    assert!(!after.core.contains("赤字"));
    assert!(after.core.contains("黒字"));
    assert_eq!(after.ids, [3]);
    Ok(())
}

#[test]
fn core_budget_counts_metadata_and_protects_other_channels() -> Result<()> {
    let mut db = Memory::new(Tokenizer::Trigram)?;
    let pin = add("channel", "core", 3, &"🍵".repeat(293));
    commit(&mut db, A, &vec![pin; 4])?;
    let full = db.recall(A, "")?;
    assert_eq!(full.core.chars().count(), CORE);
    let tiny = add("global", "core", 1, "新");
    let side = add("global", "episode", 2, "影響確認");
    assert!(matches!(commit(&mut db, B, &[side, tiny]), Err(Error::Full)));
    assert_eq!(db.recall(A, "影響確認")?, full);
    assert_eq!(db.recall(B, "影響確認")?, Default::default());
    commit(&mut db, B, &[add("channel", "core", 5, "別案件")])?;
    assert_eq!(db.recall(A, "??")?, full);
    commit(&mut db, A, &[forget(1)])?;
    assert_eq!(db.recall(A, "")?.core.chars().count(), CORE - 300);
    Ok(())
}

#[test]
fn episode_budget_skips_oversized_rows_and_counts_json_escapes() -> Result<()> {
    let mut db = Memory::new(Tokenizer::Unicode61)?;
    let short = add("global", "episode", 1, "会議用");
    let long = add("global", "episode", 5, &("会議用".to_owned() + &"\"".repeat(297)));
    commit(&mut db, A, std::slice::from_ref(&short))?;
    let only = db.recall(A, "会議用")?;
    let n = only.episodes.chars().count();
    commit(&mut db, A, &vec![long; 3])?;
    let selected = db.recall(A, "会議用")?;
    assert!(selected.episodes.chars().count() <= super::store::EPISODES);
    assert_eq!(selected.ids, [4, 3, 1]);
    assert_eq!(db.with_budget(A, "会議用", n)?, only);
    assert!(db.with_budget(A, "会議用", n - 1)?.episodes.is_empty());
    assert!(db.recall(A, "*?（）")?.episodes.is_empty());
    Ok(())
}

#[test]
fn ties_use_importance_recency_then_id_and_queries_are_literal() -> Result<()> {
    let mut db = Memory::new(Tokenizer::Unicode61)?;
    let item = |n| add("global", "episode", n, "会議用");
    commit(&mut db, A, &[item(5)])?;
    let later = Context { day: 61, ..A };
    commit(&mut db, later, &[item(5), item(1), item(5)])?;
    assert_eq!(db.recall(later, "会議用")?.ids, [4, 2, 3]);
    assert_eq!(db.recall(later, "会議用\" OR \"*) NOT {bad}:NEAR")?.ids, [4, 2, 3]);
    Ok(())
}
