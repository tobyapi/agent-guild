use guild_domain::conversation::format_reply;
use guild_domain::conversation::reply::{parse_output, MemoryBlock, Rejection, Reply};

#[test]
fn examples_are_literal_and_unrelated_pass_labels_are_not_reserved() {
    for raw in [
        "[PASS: 230件]",
        "[PASS:reaction]",
        "説明 `[PASS:react=👀]` 以上",
        "``[PASS:react=👀]``",
        "> [PASS:react=👍]",
        "例\n~~~text\n[PASS:react=👍]\n~~~",
        "````text\n```\n[PASS:react=👍]\n````",
    ] {
        assert_eq!(format_reply(raw, "ハル").as_deref(), Some(raw));
    }
}

#[test]
fn only_skill_usage_may_accompany_a_reaction() {
    let footer = "```skill-usage\n[\"sample\"]\n```";
    let raw = format!("[PASS:react=👍]\n{footer}");
    let parsed = parse_output(&raw, "");
    assert_eq!(parsed.reply, Reply::Reaction { emoji: "👍", note: None });
    assert_eq!(parsed.declared, ["sample"]);
    for marker in ["[PASS:react=👀]", "[PASS]"] {
        let raw = format!("{marker}\n```memory-ops\nbad\n```\n\n```notify\n通知\n```\n{footer}");
        let parsed = parse_output(&raw, "");
        assert_eq!(parsed.reply, Reply::Pass);
        assert_eq!(parsed.memory_ops, MemoryBlock::Rejected(Rejection::WithPass));
        assert!(parsed.notify.is_none() && parsed.tasks.is_none());
    }
}

#[test]
fn ordered_blocks_are_separated_before_permissions() {
    let visible = "本文\n```tasks\n@ソラ: 確認\n```";
    let raw =
        format!("{visible}\n```memory-ops\nbad JSON\n```\n\n```notify\n通知\n```\n```skill-usage\n[\"sample\"]\n```");
    let mut parsed = parse_output(&raw, "");
    assert_eq!(parsed.reply, Reply::Post(visible.to_owned()));
    assert_eq!(parsed.tasks, Some("@ソラ: 確認\n"));
    assert_eq!(parsed.memory_ops, MemoryBlock::Ops("bad JSON\n"));
    assert_eq!(parsed.notify.as_ref().unwrap().body, "通知");
    assert_eq!(parsed.declared, ["sample"]);
    parsed.retain_notify();
    assert_eq!(parsed.reply, Reply::Post(format!("{visible}\n\n```notify\n通知\n```")));
    for bad in [
        "本文\n```memory-ops\n[]\n```\n```tasks\n@ハル: 作業\n```",
        "本文\n```notify\n通知\n```\n```memory-ops\n[]\n```",
        "本文\n```memory-ops\n[]\n```\n```memory-ops\n[]\n```",
        "本文\n````text\n```memory-ops\n[]\n```\n````",
    ] {
        assert!(!matches!(parse_output(bad, "").memory_ops, MemoryBlock::Ops(_)));
    }
}

#[test]
fn earlier_skill_footer_cannot_enable_a_later_action() {
    let footer = "```skill-usage\n[]\n```";
    let raw = format!("本文\n{footer}\n\n```notify\n通知\n```");
    assert!(parse_output(&raw, "").notify.is_none());
    let raw = format!("{footer}\n[PASS:react=👍]");
    assert_eq!(parse_output(&raw, "").reply, Reply::Pass);
}

#[test]
fn memory_block_classifies_only_top_level_openers() {
    use MemoryBlock::{Absent, Rejected};
    use Rejection::{Duplicate, Format, Order, Unclosed, WithPass};
    let m = "```memory-ops\n[]\n```";
    for (raw, expected) in [
        ("本文".to_owned(), Absent),
        (m.to_owned(), Rejected(Format)),
        ("```memory-ops\n[]".to_owned(), Rejected(Unclosed)),
        (format!("````md\n{m}\n````"), Absent),
        (format!("> {}", m.replace('\n', "\n> ")), Absent),
        (format!("本文\n{m}\n{m}"), Rejected(Duplicate)),
        (format!("本文\n{m}\n追記"), Rejected(Order)),
        (format!("本文\n{m}\n```tasks\n@ハル: 依頼\n```"), Rejected(Order)),
        (format!("本文\n{}", m.to_uppercase()), Rejected(Format)),
        ("本文\n```memory-ops\n[]".to_owned(), Rejected(Unclosed)),
        (format!("本文[PASS]\n{m}"), Rejected(WithPass)),
        (format!("[PASS:react=👀]\n{m}"), Rejected(WithPass)),
    ] {
        assert_eq!(parse_output(&raw, "").memory_ops, expected, "{raw}");
    }
}

#[test]
fn pass_examples_do_not_reject_memory_but_prose_still_does() {
    for example in [
        "例\n```text\n[PASS]\n```",
        "~~~\n[PASS]\n~~~",
        "````md\n```\n[PASS]\n```\n````",
        "例 `[PASS]`",
        "``例 `[PASS]` と [PASS:react=👀]``",
        "  > [PASS]",
        "例\n> [PASS:react=👀]\n> [PASS]",
        "```tasks\n@ハル: [PASS] を説明\n```",
    ] {
        let raw = format!("説明します。\n{example}\n```memory-ops\n[]\n```");
        assert_eq!(parse_output(&raw, "").memory_ops, MemoryBlock::Ops("[]\n"), "{raw}");
        for marker in ["[PASS]", "[PASS:react=👀]"] {
            let mixed = format!("回答`[PASS]` {marker} `[PASS]`\n{raw}");
            assert_eq!(parse_output(&mixed, "").memory_ops, MemoryBlock::Rejected(Rejection::WithPass), "{mixed}");
        }
    }
}

#[test]
fn only_with_pass_gets_a_distinct_memory_problem() {
    use guild_domain::memory::Problem;
    use Rejection::{Duplicate, Format, Order, Unclosed, WithPass};
    assert_eq!(MemoryBlock::Rejected(WithPass).operations(), Err(Problem::WithPass));
    for reason in [Unclosed, Duplicate, Order, Format] {
        assert_eq!(MemoryBlock::Rejected(reason).operations(), Err(Problem::Format));
    }
}

#[test]
fn body_check_uses_original_offsets_before_tasks_memory_and_notification() {
    for tasks in ["", "```tasks\r\n@ハル: 調査\r\n```\r\n"] {
        for body in ["", "本文📝"] {
            let raw = format!("ソラ： {body}\r\n{tasks}```memory-ops\r\n[]\r\n```\r\n\r\n```notify\r\n通知\r\n```");
            let parsed = parse_output(&raw, "ソラ");
            let expected =
                if body.is_empty() { MemoryBlock::Rejected(Rejection::Format) } else { MemoryBlock::Ops("[]\r\n") };
            assert_eq!(parsed.memory_ops, expected, "{raw}");
            if !body.is_empty() {
                assert_eq!(parsed.notify.unwrap().body, "通知");
                assert_eq!(parsed.tasks.is_some(), !tasks.is_empty());
            }
        }
    }
}
