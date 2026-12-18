//! 最終返答の案内と実際の読み取り条件の対応。
use super::{
    agent, backend, system_prompt, system_prompt_with_agents, system_prompt_with_backends, BackendInfo, Permissions,
};

#[test]
fn pass_condition_matches_the_original_in_full() {
    let expected = "- 返答する必要がない、他のメンバーがすでに十分答えている、などの場合は [PASS] とだけ出力してください（何も投稿されません）。";
    let read_only = BackendInfo { capabilities: Permissions::default(), ..backend("claude") };
    for prompt in [system_prompt("haru", &[], ""), system_prompt_with_backends("haru", &[], "", &[read_only])] {
        let lines: Vec<_> = prompt.lines().filter(|line| line.contains("[PASS] とだけ")).collect();
        assert_eq!(lines, [expected]);
    }
}

#[test]
fn everyone_gets_the_memory_rules_and_the_purpose_follows_file_access() {
    let writer =
        "- このチャンネルで決まったことだけを記憶欄に書きます。人間の好みや作業メモは MEMORY.md へ。アプリが記憶欄を保存し、関連する話題で示します。";
    let read_only = BackendInfo { capabilities: Permissions::default(), ..backend("claude") };
    for template in guild_domain::agent::templates() {
        let agents = [agent("haru", &template.id, "ハル")];
        let prompt = system_prompt_with_agents("haru", &[], "", &[], &agents);
        assert!(prompt.contains("MEMORY.md に追記してください"));
        assert!(prompt.lines().any(|line| line == writer), "{}", template.id);
        // ファイルを書けなくても記憶欄は使える（保存するのはアプリ）。メモの代わりになると伝える
        let prompt = system_prompt_with_agents("haru", &[], "", std::slice::from_ref(&read_only), &agents);
        assert!(prompt.contains("```memory-ops") && prompt.contains("importance"), "{}", template.id);
        assert!(prompt.contains("これがあなたのメモです") && !prompt.lines().any(|line| line == writer));
        assert!(!prompt.contains("MEMORY.md に追記してください"));
    }
}

#[test]
fn the_memory_rules_explain_the_board_classes_and_the_edit_operations() {
    use guild_domain::memory::{parse_ops, Kind, Op};
    let prompt = system_prompt("haru", &[], "");
    for word in ["board", "scratch", "lesson", "SUPERSEDE", "FORGET", "MERGE"] {
        assert!(prompt.contains(word), "{word}");
    }
    // 案内に書いた形は、そのまま読み取れる
    let line = prompt.lines().find(|line| line.contains("SUPERSEDE")).unwrap();
    let examples: Vec<&str> =
        line.split('{').skip(1).filter_map(|rest| rest.split_once('}')).map(|(json, _)| json).collect();
    assert_eq!(examples.len(), 3);
    for json in examples {
        assert!(parse_ops(&format!("[{{{json}}}]")).is_ok(), "{json}");
    }
    let board = r#"[{"op":"ADD","scope":"channel","kind":"board","importance":3,"body":"目的"}]"#;
    assert!(matches!(parse_ops(board).unwrap()[0], Op::Add { kind: Kind::Board, .. }));
    assert!(parse_ops(&board.replace("channel", "global")).is_err(), "黒板はチャンネルにだけ書ける");
}

#[test]
fn advertised_memory_limits_match_the_parser() {
    use guild_domain::memory::parse_ops;
    let (max_ops, max_body, max_importance) = (8, 300, 5);
    let rule = format!(
        "- 記憶のJSONは1行で1〜{max_ops}件。bodyは改行なしの1〜{max_body}字（前後の空白不可）、importanceは1〜{max_importance}。"
    );
    let prompt = system_prompt("haru", &[], "");
    assert!(prompt.lines().any(|line| line == rule));
    let (_, example) = prompt.split_once("```memory-ops\n").unwrap();
    let (json, _) = example.split_once("\n```").unwrap();
    let ops: Vec<serde_json::Value> = serde_json::from_str(json).unwrap();
    let mut op = ops[0].clone();
    for count in [0, 1, max_ops, max_ops + 1] {
        let input = serde_json::to_string(&vec![&op; count]).unwrap();
        assert_eq!(parse_ops(&input).is_ok(), (1..=max_ops).contains(&count));
    }
    assert!(parse_ops(&json.replacen('[', "[\n", 1)).is_err());
    for importance in [0, 1, max_importance, max_importance + 1] {
        op["importance"] = importance.into();
        assert_eq!(parse_ops(&format!("[{op}]")).is_ok(), (1..=max_importance).contains(&importance));
    }
    op["importance"] = 3.into();
    for length in [0, 1, max_body, max_body + 1] {
        op["body"] = "🌱".repeat(length).into();
        assert_eq!(parse_ops(&format!("[{op}]")).is_ok(), (1..=max_body).contains(&length));
    }
    op["body"] = "要\n点".into();
    let input = format!("[{op}]");
    assert!(!input.contains('\n') && input.contains(r"要\n点"));
    assert_eq!(parse_ops(&input), Err(guild_domain::memory::Problem::Format));
    for body in [" 要点", "要点 "] {
        op["body"] = body.into();
        assert!(parse_ops(&format!("[{op}]")).is_err());
    }
}

#[test]
fn memory_example_parses_in_the_advertised_order_for_every_agent() {
    let read_only = BackendInfo { capabilities: Permissions::default(), ..backend("claude") };
    let prompt = system_prompt_with_backends("haru", &[], "", &[read_only]);
    assert!(prompt.contains("memory-ops") && prompt.contains("→記憶"), "読み取り専用でも記憶欄を使える");
    let prompt = system_prompt("haru", &[], "");
    for rule in [
        "大文字・小文字厳守",
        "tasksと記憶の間に本文やa2uiは不可",
        "途中投稿（post）の記憶は無効",
        "記憶は相槌・[PASS] と併用不可",
    ] {
        assert!(prompt.contains(rule), "{rule}");
    }
    let (_, example) = prompt.split_once("```memory-ops\n").unwrap();
    let (json, _) = example.split_once("\n```").unwrap();
    let raw = format!("本文\n```tasks\n@ソラ: 作業\n```\n```memory-ops\n{json}\n```\n\n```notify\n完了\n```");
    let parsed = guild_domain::conversation::reply::parse_output(&raw, "");
    assert_eq!(parsed.memory_ops.operations().unwrap().len(), 1);
    assert!(parsed.tasks.is_some() && parsed.notify.is_some());
}

#[test]
fn reaction_example_is_standalone_even_for_read_only_agents() {
    use guild_domain::conversation::reply::{parse_reply, Reply};
    let read_only = BackendInfo { capabilities: Permissions::default(), ..backend("claude") };
    for prompt in [system_prompt("haru", &[], ""), system_prompt_with_backends("haru", &[], "", &[read_only])] {
        let token = "[PASS:react=👍]";
        let expected =
            "- あなた宛ての発言への相槌は最終返答に [PASS:react=👍] 単独。相談・割り振り・まとめは無回答扱い。";
        assert!(prompt.lines().any(|line| line == expected));
        assert!(!prompt.contains("skill-usageのみ併記可"));
        assert_eq!(parse_reply(token, ""), Reply::Reaction { emoji: "👍", note: None });
    }
}
