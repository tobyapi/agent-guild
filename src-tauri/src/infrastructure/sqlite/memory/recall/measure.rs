//! 明示的に指定した release 試験でのみ、外部の問題集を読む。
mod fixture;

use super::recall;
use fixture::{Data, Query, NOW};
use rusqlite::Connection;
use serde_json::{json, Value};
use std::{env, fs, io::Write, time::Instant};

const CATEGORIES: [&str; 6] = ["word3", "word2", "mixed", "paraphrase", "neg_field", "neg_unrelated"];
const DEV: &str = include_str!("measure/dev.json");

#[derive(Default)]
struct Stats {
    counts: [usize; 6],
    leaks: usize,
    max_cards: usize,
    max_chars: usize,
}

fn assess(db: &Connection, data: &Data, q: &Query, stats: &mut Stats) -> Value {
    let result = recall(db, &q.agent, &q.channel, &q.text, NOW).unwrap();
    let mut returned = Vec::new();
    let mut hit = false;
    let mut leaks = 0;
    assert!(result.core.is_empty());
    for line in result.episodes.lines() {
        let (row, body): (i64, String) = serde_json::from_str(line).unwrap();
        let c = &data.cards[(row - 1) as usize];
        assert_eq!(c.body, body);
        leaks += usize::from(!c.visible(q));
        hit |= q.expect.contains(&c.id);
        returned.push(json!({"id":c.id}));
    }
    let chars = result.episodes.chars().count();
    stats.leaks += leaks;
    stats.max_chars = stats.max_chars.max(chars);
    stats.max_cards = stats.max_cards.max(returned.len());
    let i = CATEGORIES.iter().position(|name| *name == q.category).unwrap();
    let false_positive = q.expect.is_empty() && !returned.is_empty();
    stats.counts[i] += usize::from(hit || false_positive);
    json!({"query":q.id,"category":q.category,"returned":returned,"chars":chars,
        "hit":hit,"false_positive":false_positive,"leaks":leaks})
}

fn summary(stats: &Stats, p95: f64) -> Value {
    let [w3, w2, mixed, para, field, other] = stats.counts;
    let positive = w3 + w2 + mixed;
    let negative = field + other;
    json!({"word3":w3,"word2":w2,"mixed":mixed,"paraphrase":para,"neg_field":field,"neg_unrelated":other,
        "positive_hits":positive,"false_positives":negative,"leaks":stats.leaks,
        "max_cards":stats.max_cards,"max_chars":stats.max_chars,"p95_ms":p95})
}

// 速度測定は固定した dev 由来の1000件。外部の問題を繰り返さない。
fn latency(db: &Connection, workload: &Data) -> f64 {
    let mut times = Vec::new();
    for round in 0..=5 {
        for q in &workload.queries {
            let start = Instant::now();
            let result = recall(db, &q.agent, &q.channel, &q.text, NOW).unwrap();
            let elapsed = start.elapsed();
            std::hint::black_box(result);
            if round > 0 {
                times.push(elapsed);
            }
        }
    }
    times.sort_unstable();
    times[(times.len() * 95).div_ceil(100) - 1].as_secs_f64() * 1000.0
}

#[test]
#[ignore = "manual release measurement with RECALL_INPUT and RECALL_OUTPUT"]
fn measure_recall() {
    assert!(!std::hint::black_box(cfg!(debug_assertions)), "use cargo test --release");
    let input = env::var_os("RECALL_INPUT").unwrap();
    let output = env::var_os("RECALL_OUTPUT").unwrap();
    let data = Data::read(&fs::read_to_string(input).unwrap());
    let workload = Data::read(DEV);
    // 全計測クエリに同じ1000件が見えることを保証する。
    let owner = &workload.queries[0];
    assert!(workload.queries.iter().all(|q| q.agent == owner.agent && q.channel == owner.channel));
    let db = data.database(false);
    let speed = workload.database(true);
    let totals = CATEGORIES.map(|name| data.queries.iter().filter(|q| q.category == name).count());
    let mut out = fs::File::create_new(output).unwrap();
    let mut stats = Stats::default();
    let details = db
        .with(|conn| Ok(data.queries.iter().map(|q| assess(conn, &data, q, &mut stats)).collect::<Vec<_>>()))
        .unwrap();
    let p95 = speed.with(|conn| Ok(latency(conn, &workload))).unwrap();
    let summary = summary(&stats, p95);
    println!("pair_df {summary}");
    let report = json!({"categories":CATEGORIES,"totals":totals,"card_count":data.cards.len(),
        "speed":{"episodes":1000,"samples":5*workload.queries.len(),"warmup":workload.queries.len()},
        "runs":[{"name":"pair_df","summary":summary,"details":details}]});
    serde_json::to_writer_pretty(&mut out, &report).unwrap();
    out.flush().unwrap();
}
