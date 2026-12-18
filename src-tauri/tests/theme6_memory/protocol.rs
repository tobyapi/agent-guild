use super::footer::{extract, Kind, Op, Scope};
use guild_domain::{
    conversation::reply::{parse_output, MemoryBlock, Reply},
    delegation::plan_tasks,
    ids::AgentId,
};
use serde_json::json;

const ADD: &str = r#"[{"op":"ADD","scope":"channel","kind":"episode","importance":3,"body":"週報は短く。"}]"#;
const TASK: &str = "\n\n```tasks\n@test: 確認\n```";
const NOTIFY: &str = "\n\n```notify\n作業完了\n```";
const SKILL: &str = "\n\n```skill-usage\n[\"demo\"]\n```";

fn block(json: &str) -> String {
    format!("\n\n```memory-ops\n{json}\n```")
}

#[test]
fn controls_round_trip_through_existing_domain_parsers() {
    for task in ["", TASK] {
        for notify in ["", NOTIFY] {
            for skill in ["", SKILL] {
                let raw = format!("完了。{task}{}{notify}{skill}", block(ADD));
                let raw = raw.replace('\n', "\r\n");
                let parsed = parse_output(&raw, "bot");
                let ops = parsed.memory_ops.operations().unwrap();
                assert_eq!(parsed.reply, Reply::Post(format!("完了。{task}").replace('\n', "\r\n")));
                assert_eq!(
                    ops,
                    [Op::Add {
                        scope: Scope::Channel,
                        kind: Kind::Episode,
                        importance: 3,
                        body: "週報は短く。".into(),
                        class: Default::default(),
                    }]
                );
                assert_eq!(parsed.declared.len(), usize::from(!skill.is_empty()));
                assert_eq!(parsed.notify.is_some(), !notify.is_empty());
                let plan = parsed.tasks.map(|t| plan_tasks(t, &AgentId::new("bot"), &[]));
                assert_eq!(plan.is_some(), !task.is_empty());
                if let Some(plan) = plan {
                    assert_eq!(plan.unassignable, ["test"]);
                }
            }
        }
    }
}

#[test]
fn ordinary_replies_quoted_examples_and_longer_fences_are_inert() {
    for raw in [
        "本文\r\n".to_owned(),
        "[PASS:react=👍]".to_owned(),
        format!("完了。{TASK}{NOTIFY}{SKILL}"),
        format!("例\n````md{}\n````", block(ADD)),
        format!("例\n~~~md{}\n~~~", block(ADD)),
        block(ADD).lines().map(|s| format!("> {s}\n")).collect(),
    ] {
        assert_eq!(parse_output(&raw, "bot").memory_ops, MemoryBlock::Absent);
    }
}

#[test]
fn invalid_location_or_pass_never_authorizes_a_write() {
    let m = block(ADD);
    // フェンスなし、または未閉鎖の tasks 内にある例は最上位の開始行ではない。
    for raw in [
        format!("完了\n\nmemory-ops\n{ADD}"),
        format!("完了{}{}", TASK.trim_end_matches('`'), m),
        format!("完了{TASK}あとがき{m}"),
    ] {
        assert_eq!(parse_output(&raw, "bot").memory_ops, MemoryBlock::Absent);
    }
    let adjacent = format!("完了{}", m.replace("\n\n", "\n"));
    assert_eq!(extract(&adjacent, "bot").unwrap().1.len(), 1);
    for raw in [
        m.clone(),
        format!("[PASS]{m}"),
        format!("bot: [PASS:react=👍]{m}"),
        format!("  [PASS:react=👀 note=\"確認\"] {TASK}{m}"),
        format!("{TASK}{m}"),
        format!("完了{m}{m}"),
        format!("完了{m}追記"),
        format!("完了{m}\n追記"),
        format!("完了{m}{TASK}"),
        format!("完了{TASK}\n追記{m}"),
        format!("完了{TASK}{TASK}{m}"),
        format!("完了{NOTIFY}{m}"),
        format!("完了{SKILL}{m}"),
        format!("完了{m}{SKILL}{NOTIFY}"),
        format!("完了{m}{NOTIFY}{NOTIFY}"),
        format!("完了{m}{SKILL}{SKILL}"),
        format!("完了{}", m.trim_end_matches('`')),
        format!("完了{}", m.replace("```memory", " ```memory")),
    ] {
        assert!(extract(&raw, "bot").is_err(), "{raw}");
    }
}

#[test]
fn invalid_json_shape_limits_and_controls_reject_the_whole_list() {
    let ok = |s: &str| extract(&format!("完了{}", block(s)), "bot").is_ok();
    for bad in [
        "[]",
        "null",
        "broken",
        "[{\"op\":\"FORGET\",\"id\":0}]",
        r#"[{"op":"FORGET","id":2,"id":1}]"#,
        r#"[{"op":"SUPERSEDE","id":1,"body":""}]"#,
        r#"[{"op":"ADD"}]"#,
        r#"[{"op":"OTHER","id":1}]"#,
        r#"[{"op":"FORGET","id":1},{"op":"FORGET","id":-1}]"#,
        r#"[{"op":"SUPERSEDE","id":1,"body":"abc\nxyz"}]"#,
    ] {
        assert!(!ok(bad), "{bad}");
    }
    for bad in [
        ADD.replace("channel", "other"),
        ADD.replace("episode", "misc"),
        ADD.replace('3', "0"),
        ADD.replace('3', "6"),
        ADD.replace("週報は短く。", "　"),
        ADD.replace("週報は短く。", "🍵".repeat(301).as_str()),
        ADD.replace("\"scope\"", "\"agent\":\"other\",\"scope\""),
        ADD.replace("週報は短く。", "abc\\u0000xyz"),
        " ".repeat(16_384) + ADD,
    ] {
        assert!(!ok(&bad));
    }
    assert!(ok(&ADD.replace("週報は短く。", &"🍵".repeat(300))));
    let list = |n| serde_json::Value::Array(vec![json!({"op":"FORGET","id":1}); n]).to_string();
    assert!(ok(&list(8)));
    assert!(!ok(&list(9)));
}

// Synthetic, visible output only. No inference, model, network or files at test time.
#[test]
fn local_model_visible_samples() {
    type Record = (u16, String, u8, String, String);
    let samples: Vec<Record> = serde_json::from_str(include_str!("samples.json")).unwrap();
    for (budget, count) in [(256, 9), (1536, 3)] {
        let (mut seen, mut cutoff, mut empty, mut parsed, mut matched) = (0, 0, 0, 0, 0);
        for (_, expected, _, done, reply) in samples.iter().filter(|row| row.0 == budget) {
            seen += 1;
            cutoff += usize::from(done == "length");
            empty += usize::from(reply.is_empty());
            let Ok((_, ops)) = extract(reply, "bot") else { continue };
            if let [op] = ops.as_slice() {
                parsed += 1;
                let correct = match op {
                    Op::Add { scope, kind, importance, body, .. } => {
                        expected == "ADD"
                            && *scope == Scope::Global
                            && *kind == Kind::Episode
                            && *importance == 4
                            && body.contains("箇条書き")
                    }
                    Op::Supersede { id, body } => expected == "SUPERSEDE" && *id == 7 && body.contains("表形式"),
                    Op::Forget { id } => expected == "FORGET" && *id == 7,
                    Op::Merge { .. } => false,
                };
                matched += usize::from(correct);
            }
        }
        println!("limit={budget} count={seen} length={cutoff} empty={empty} parsed={parsed} correct={matched}");
        assert_eq!((seen, parsed, matched), (count, 0, 0));
    }
}

#[test]
fn unified_parser_payload_accepts_one_final_lf_or_crlf() {
    use guild_domain::memory::parse_ops;
    for ending in ["", "\n", "\r\n"] {
        assert_eq!(parse_ops(&format!("{ADD}{ending}")).unwrap().len(), 1);
    }
    for invalid in ["", "\n", "[]", &format!("{ADD}\n\n"), &format!("{ADD}\r"), &format!("{ADD}\n{ADD}")] {
        assert!(parse_ops(invalid).is_err());
    }
}

#[test]
fn broken_memory_retains_answer_and_task_but_never_exposes_payload() {
    for footer in [
        block("broken"),
        block(ADD).repeat(2),
        block(ADD).trim_end_matches('`').to_string(),
        block(ADD).replace("```memory-ops", " ```memory-ops"),
    ] {
        let raw = format!("回答。{TASK}{footer}");
        let parsed = parse_output(&raw, "bot");
        assert!(parsed.memory_ops.operations().is_err());
        assert_eq!(parsed.reply, Reply::Post(format!("回答。{TASK}")));
    }
    let raw = format!("回答。{TASK}{}{NOTIFY}{SKILL}", block("broken"));
    let parsed = parse_output(&raw, "bot");
    assert_eq!(parsed.reply, Reply::Post(format!("回答。{TASK}")));
    assert!(parsed.notify.is_some());
    assert_eq!(parsed.declared, ["demo"]);
    assert!(parsed.memory_ops.operations().is_err());
}
