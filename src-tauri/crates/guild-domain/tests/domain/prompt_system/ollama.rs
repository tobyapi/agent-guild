//! Ollama の道具の設定と、メモ更新・途中投稿の案内。

use super::{agent, backend, effective_permissions, system_prompt_with_agents, BackendInfo, Permissions};

#[test]
fn disabled_ollama_tools_do_not_invite_memory_edits() {
    let mut subject = agent("haru", "worker", "ハル");
    subject.backend = "ollama".to_owned();
    let info = BackendInfo { tools_option: Some("enableTools".to_owned()), ..backend("ollama") };
    let prompt = system_prompt_with_agents("haru", &[], "前回のメモ", &[info], &[subject]);
    assert_eq!(prompt.contains("前回のメモ"), !cfg!(target_os = "macos"));
    assert!(!prompt.contains("MEMORY.md に追記してください"));
    assert!(!prompt.contains("読み書きしてかまいません"));
}

#[test]
fn ollama_post_guidance_follows_tool_availability_even_without_individual_permissions() {
    use guild_domain::backend::{MidRunPost, ModelSpec};

    let mut info = BackendInfo {
        mid_run_post: Some(MidRunPost::Tool),
        tools_option: Some("enableTools".to_owned()),
        default_model: "demo".to_owned(),
        models: vec![ModelSpec {
            id: "demo".to_owned(),
            label: "demo".to_owned(),
            description: String::new(),
            efforts: vec![],
            default_effort: None,
            tools: Some(true),
            access_programs: None,
        }],
        ..backend("ollama")
    };
    for (setting, supported, available) in
        [(None, true, false), (Some(false), true, false), (Some(true), true, true), (Some(true), false, false)]
    {
        let mut subject = agent("haru", "worker", "ハル");
        subject.backend = "ollama".to_owned();
        subject.permissions = Permissions::default();
        if let Some(enabled) = setting {
            subject.backend_options.insert("enableTools".to_owned(), serde_json::json!(enabled));
        }
        info.models[0].tools = Some(supported);
        assert_eq!(effective_permissions(&subject, Some(&info)), Permissions::default());
        let prompt = system_prompt_with_agents("haru", &[], "", std::slice::from_ref(&info), &[subject]);
        assert_eq!(prompt.contains("## 作業中の投稿"), available);
        assert_eq!(prompt.contains("post ツール"), available);
        assert_eq!(prompt.contains("ツールは使えない"), !available);
        assert_eq!(prompt.contains("会話だけ"), !available);
    }
}
