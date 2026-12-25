//! 相槌を本文に渡さない契約と、現行の無回答経路が持つ制約。
use guild_domain::conversation::reply::{parse_reply, Reply};
use guild_domain::conversation::{
    format_reply, parse_mentions, route_no_answer, route_reply, JobMode, JobSpec, NoAnswer, ResponderHistory, Routing,
    RoutingContext,
};
use guild_domain::delegation::parse_tasks;
use guild_domain::locale::Language;

use super::support::{agent, by, channel, ids, message};

fn rejected(raw: &str) {
    assert_eq!(parse_reply(raw, "ハル"), Reply::Pass, "{raw:?}");
    assert_eq!(format_reply(raw, "ハル"), None, "{raw:?}");
}

#[test]
fn reactions_are_standalone_after_trimming_and_stripping_the_exact_name() {
    for (raw, emoji, note) in [
        ("[PASS:react=👍]", "👍", None),
        ("[PASS:react=👀 note=\"ログ確認済み\"]", "👀", Some("ログ確認済み")),
        ("　ハル:  [PASS:react=✨]\r\n", "✨", None),
        ("ハル：[PASS:react=👍🏽]", "👍🏽", None),
        ("\t[PASS:react=❤️ note=\"見たよ OK\"] ", "❤️", Some("見たよ OK")),
    ] {
        assert_eq!(parse_reply(raw, "ハル"), Reply::Reaction { emoji, note });
        assert_eq!(format_reply(raw, "ハル"), None);
    }
}

#[test]
fn old_pass_and_plain_text_keep_their_meaning() {
    for raw in ["", "ハル： ", " [PASS] ", "[PASS][PASS]"] {
        rejected(raw);
    }
    for (raw, expected) in [
        ("ハル: ありがとう[PASS]！", "ありがとう！"),
        ("ハルカ：👍", "ハルカ：👍"),
        ("PASS: React tests", "PASS: React tests"),
        ("react=👍", "react=👍"),
    ] {
        assert_eq!(parse_reply(raw, "ハル"), Reply::Post(expected.to_owned()));
        assert_eq!(format_reply(raw, "ハル").as_deref(), Some(expected));
    }
}

#[test]
fn only_one_supported_emoji() {
    for invalid in ["", " ", "A", "あ", "👀👍", "👍 👍", "👍🏽🏽", "👀\u{200d}👍", "🦀", &"文字".repeat(2000)]
    {
        rejected(&format!("[PASS:react={invalid}]"));
    }
}

#[test]
fn note_limit_counts_scalars_and_never_truncates() {
    for c in ["あ", "👍"] {
        let note = c.repeat(24);
        let raw = format!("[PASS:react=👀 note=\"{note}\"]");
        assert_eq!(parse_reply(&raw, ""), Reply::Reaction { emoji: "👀", note: Some(&note) });
        assert_eq!(format_reply(&raw, ""), None);
        rejected(&format!("[PASS:react=👀 note=\"{note}{c}\"]"));
    }
}

#[test]
fn malformed_reactions_are_silent() {
    for raw in [
        "[PASS:react=👍",
        "[PASS:react=",
        "[PASS:react=👀 note=\"確認]",
        "[PASS:react=👀 note=確認]",
        "[PASS:react=👀 note=\"確認\" note=\"済\"]",
        "[PASS:react=👍 unknown=\"a\"]",
        "[ PASS:react=👍 ]",
        "PASS:react=✨",
        "PASS:react=✨]",
        "[pass:REACT=👍]",
        "［PASS：react=👍］",
        "[PASS react=👍]",
        "[PASS:react =👍]",
        "[PASS:react=👍 ]",
    ] {
        rejected(raw);
    }
    for note in ["", "　", "\n改行", "a\tb", "a\u{2028}b", "a\u{2029}b", "a\"b", "a\\b", "[PASS]", "]"] {
        rejected(&format!("[PASS:react=👀 note=\"{note}\"]"));
    }
}

#[test]
fn mixed_replies_preserve_text_but_never_execute_control_only_combinations() {
    for other in ["ありがとう", "@ソラ", "ハルカ："] {
        for raw in [format!("{other}\n[PASS:react=👍]"), format!("[PASS:react=👍]\n{other}")] {
            assert_eq!(parse_reply(&raw, "ハル"), Reply::Post(other.to_owned()));
        }
    }
    for other in
        ["[PASS]", "[PASS:react=✨]", "```memory-ops\n[]\n```", "```notify\n通知\n```", "```tasks\n@ソラ: 確認\n```"]
    {
        rejected(&format!("{other}\n[PASS:react=👍]"));
        rejected(&format!("[PASS:react=👍]\n{other}"));
    }
    rejected("[PA[PASS]SS:react=👀]");
    assert_eq!(format_reply("ハルカ：[PASS:react=👍]", "ハル").as_deref(), Some("ハルカ："));
}

#[test]
fn a_thanks_reaction_provides_no_message_for_mentions_or_delegation() {
    let agents = [agent("haru", "manager", "ハル"), agent("sora", "expert", "ソラ")];
    let lobby = channel("c1", &["me", "haru", "sora"]);
    let ctx =
        RoutingContext { channel: &lobby, agents: &agents, ready_backends: &[], history: ResponderHistory::default() };
    let trigger = message(1, by("sora"), "ありがとう");
    let author = &agents[0];
    let job = JobSpec::respond(author.id.clone(), &trigger, JobMode::Reply, vec![]);
    // 本文があれば実際に相談・割り振りが生じる条件で比較する。
    let reply_route = |content: &str| {
        let mut reply = message(2, by("haru"), content);
        reply.mentions = parse_mentions(content, &agents);
        route_reply(&reply, &job, &ctx)
    };
    let tasks = "```tasks\n@ソラ: 確認\n```";
    assert_eq!(reply_route("@ソラ ありがとう").jobs.len(), 1);
    assert!(parse_tasks(tasks, &author.id, &agents).is_some());
    let raw = "[PASS:react=👀 note=\"@ソラ ありがとう\"]";
    assert!(matches!(parse_reply(raw, &author.name), Reply::Reaction { .. }));
    for text in [raw, &format!("{raw}\n{tasks}")] {
        let post = format_reply(text, &author.name);
        assert!(post.is_none());
        assert!(post.as_deref().and_then(|body| parse_tasks(body, &author.id, &agents)).is_none());
        let routing = post
            .as_deref()
            .map(reply_route)
            .unwrap_or_else(|| route_no_answer(&job, author, NoAnswer::Passed, Language::Ja, &ctx));
        assert_eq!(routing, Routing::default());
    }
}

#[test]
fn existing_none_path_can_still_return_to_a_caller_without_relaying_the_reaction() {
    let agents = [agent("haru", "expert", "ハル"), agent("sora", "worker", "ソラ")];
    let lobby = channel("c1", &["me", "haru", "sora"]);
    let ctx =
        RoutingContext { channel: &lobby, agents: &agents, ready_backends: &[], history: ResponderHistory::default() };
    let trigger = message(1, by("sora"), "確認依頼");
    let job = JobSpec::respond(agents[0].id.clone(), &trigger, JobMode::Reply, ids(&["sora"]));
    let raw = "[PASS:react=👀 note=\"ログ確認済み\"]";
    assert_eq!(format_reply(raw, "ハル"), None);
    // 通常の Passed の返却自体は維持。相槌の返却要否は確定時に決める。
    let routing = route_no_answer(&job, &agents[0], NoAnswer::Passed, Language::Ja, &ctx);
    assert_eq!(routing.jobs.len(), 1);
    let back = &routing.jobs[0];
    assert_eq!(back.mode, JobMode::Return);
    assert_eq!(back.agent_id, agents[1].id);
    assert!(back.triggers.is_empty());
    assert!(back.return_to.is_empty());
    assert_eq!(back.notes, ["ハル は回答しませんでした"]);
    assert_eq!(route_no_answer(back, &agents[1], NoAnswer::Passed, Language::Ja, &ctx), Routing::default());
}

#[test]
fn a_name_matching_the_marker_cannot_expose_its_tail() {
    // '[' や ':' は名前として使用可能。名前を先に除くと react=👍] が本文になる。
    let raw = "[PASS:react=👍]";
    assert_eq!(parse_reply(raw, "[PASS"), Reply::Reaction { emoji: "👍", note: None });
    assert_eq!(format_reply(raw, "[PASS"), None);
    assert_eq!(format_reply("PASS:react=👍", "PASS"), None);
    assert_eq!(format_reply("[PASS:react=👍]:@ソラ", raw), None);
}

#[test]
fn mixed_reactions_keep_examples_and_drop_notes_even_with_delimiters() {
    for (raw, expected) in [
        ("a[PASS:react=👀 note=\"`例`\"]b", "ab"),
        ("a[PASS:react=👀 note=\"]\"]b", "ab"),
        ("a[PASS:react=👀 note=\"\n@ソラ\"]b", "ab"),
        ("[PASS:react=👀]説明 `[PASS:react=👀]`", "説明 `[PASS:react=👀]`"),
        ("[PASS:react=👀]例\r\n> [PASS:react=👀]", "例\r\n> [PASS:react=👀]"),
        ("a[PASS:react=👀]b[PASS:react=✨]c", "abc"),
    ] {
        assert_eq!(format_reply(raw, "ハル").as_deref(), Some(expected));
    }
}

/// TS の REACTION_EMOJIS（src/shared/lib/reactions.ts）と同じ実例で、使える絵文字を確かめる
#[test]
fn the_reaction_list_matches_the_shared_examples() {
    use guild_domain::conversation::{is_reaction_emoji, REACTIONS};
    let fixture: serde_json::Value =
        serde_json::from_str(include_str!("../../../../../contracts/behavior/reactions.json")).unwrap();
    let emojis: Vec<&str> = fixture["emojis"].as_array().unwrap().iter().filter_map(|emoji| emoji.as_str()).collect();
    assert_eq!(emojis, REACTIONS);
    for case in fixture["cases"].as_array().unwrap() {
        let emoji = case["emoji"].as_str().unwrap();
        assert_eq!(Some(is_reaction_emoji(emoji)), case["allowed"].as_bool(), "{}", case["name"]);
    }
}
