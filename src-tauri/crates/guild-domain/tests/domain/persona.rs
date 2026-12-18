//! 4層ペルソナのプロンプト化（呼称・思考コンパス・個別の仕事ルール）と、容量ゲージ・実声テストの材料。

use guild_domain::agent::{normalize_agent_input, AgentInput, Persona, INSTRUCTIONS_MAX_CHARS, SLOT_MAX_CHARS};
use guild_domain::locale::Language;
use guild_domain::profile::Profile;
use guild_domain::prompt::{
    audition_prompt, audition_system_prompt, build_system_prompt, measure, AuditionScene, PromptContext,
    SYSTEM_PROMPT_CAPACITY,
};
use guild_domain::voice::Expressiveness;

use super::support::{agent, channel};
use super::voice::person;

fn system(persona: Persona) -> String {
    let mut person = person(&[]);
    person.persona = persona;
    with_context(&person, build_system_prompt)
}

fn with_context<T>(person: &guild_domain::agent::Agent, run: impl FnOnce(&PromptContext<'_>) -> T) -> T {
    let channel = channel("c1", &["me", "a1"]);
    let profile = Profile::default();
    let agents = [person.clone()];
    let ctx = PromptContext {
        agent: person,
        permissions: person.permissions,
        channel: &channel,
        agents: &agents,
        backends: &[],
        me: &profile,
        skills: &[],
        memory: "",
        now_label: "2026年11月8日(日) 15:30",
        time_label: &|_| String::new(),
        attachment_path: &|_, _| String::new(),
        delegation: None,
        language: Language::Ja,
        worktree_home: "",
        consolidation: &[],
    };
    run(&ctx)
}

#[test]
fn a_default_persona_adds_nothing_to_the_persona_lines() {
    let prompt = system(Persona::default());
    for label in ["- 一人称:", "- 人間の呼び方:", "- 仲間の呼び方:", "- 口癖・語尾:", "- 判断:", "- 伝え方:", "- 発想:"]
    {
        assert!(!prompt.lines().any(|line| line.starts_with(label)), "{label}");
    }
    assert!(!prompt.contains("## 個別の仕事ルール"));
}

#[test]
fn address_slots_compass_and_instructions_are_compiled_into_the_persona() {
    let mut persona = Persona::default();
    persona.address.first_person = "ぼく".into();
    persona.address.user = "マスター".into();
    persona.address.peers = "〜さん".into();
    persona.address.catchphrase = "なるほど".into();
    persona.axes.boldness = -2;
    persona.axes.empathy = 1;
    persona.axes.divergence = 2;
    persona.instructions = "調査の前に、確かめることを1行で宣言する。".into();
    let prompt = system(persona);
    for line in [
        "- 一人称: 「ぼく」",
        "- 人間の呼び方: 「マスター」",
        "- 仲間の呼び方: 「〜さん」",
        "- 口癖・語尾: 「なるほど」（自然に出る場面だけ。毎文には付けない）",
        "- 判断: 慎重さを最優先します。",
        "- 伝え方: 相手の状況に一言触れてから、結論と背景を伝えます。",
        "- 発想: 発想を広げます。",
    ] {
        assert!(prompt.lines().any(|found| found.starts_with(line)), "{line}");
    }
    let rules = prompt.split_once("## 個別の仕事ルール\n").unwrap().1;
    assert!(rules.contains("調査の前に、確かめることを1行で宣言する。"));
    assert!(rules.contains("アプリ固有のルール（安全・権限・必須書式）の次に優先"));
    let (before, _) = prompt.split_once("## 個別の仕事ルール").unwrap();
    assert!(!before.contains("## あなたの仕事"), "人格のすぐ後、アプリの仕事の案内より前に置く");
}

#[test]
fn every_compass_step_has_its_own_principle() {
    let mut seen = std::collections::HashSet::new();
    for value in [-2, -1, 1, 2] {
        let mut persona = Persona::default();
        persona.axes.boldness = value;
        persona.axes.empathy = value;
        persona.axes.divergence = value;
        let prompt = system(persona);
        for label in ["- 判断: ", "- 伝え方: ", "- 発想: "] {
            let line = prompt.lines().find(|line| line.starts_with(label)).unwrap_or_else(|| panic!("{label}{value}"));
            assert!(seen.insert(line.to_owned()), "{line}");
        }
    }
    assert_eq!(seen.len(), 12);
}

#[test]
fn persona_input_is_normalized_and_long_rules_are_rejected() {
    let mut input: AgentInput =
        serde_json::from_str(include_str!("../../../../../contracts/ipc/agent-input.json")).unwrap();
    input.persona.axes.boldness = 9;
    input.persona.address.first_person = format!("  ぼく\n{}", "あ".repeat(80));
    input.persona.instructions = format!("  {}  ", "規".repeat(INSTRUCTIONS_MAX_CHARS));
    let saved = normalize_agent_input(input.clone(), None).unwrap();
    assert_eq!(saved.persona.axes.boldness, 2);
    assert_eq!(saved.persona.address.first_person.chars().count(), SLOT_MAX_CHARS);
    assert!(!saved.persona.address.first_person.contains('\n'));
    assert_eq!(saved.persona.instructions.chars().count(), INSTRUCTIONS_MAX_CHARS);
    input.persona.instructions.push('規');
    let error = normalize_agent_input(input, None).unwrap_err();
    assert_eq!(error.field(), Some("persona"));
}

#[test]
fn the_gauge_counts_the_whole_prompt_and_the_part_the_user_controls() {
    let mut person = person(&["mivg"]);
    let plain = with_context(&person, |ctx| measure(ctx, "", Expressiveness::Standard));
    assert_eq!(plain.limit, SYSTEM_PROMPT_CAPACITY);
    assert!(plain.persona > 0 && plain.persona < plain.used && plain.used < plain.limit);
    let system = with_context(&person, build_system_prompt);
    assert_eq!(plain.used, system.encode_utf16().count(), "JS の length と同じ数え方");
    person.persona.instructions = "🙂".repeat(100);
    let longer = with_context(&person, |ctx| measure(ctx, "共通", Expressiveness::Standard));
    assert!(longer.persona >= plain.persona + 200, "絵文字は2単位");
    assert!(longer.used > plain.used + 200);
}

#[test]
fn the_audition_uses_only_the_persona_and_voice_and_names_the_scene() {
    let mut actor = agent("a1", "worker", "ミナ");
    actor.persona.address.first_person = "ぼく".into();
    let system = audition_system_prompt(&actor, Language::En, Expressiveness::Quiet);
    assert!(system.starts_with("# Language\n"));
    assert!(system.contains("あなたは「ミナ」です。") && system.contains("- 一人称: 「ぼく」"));
    assert!(system.contains("全体設定が「静寂」") && system.contains("## 声の試し読み"));
    assert!(!system.contains("## あなたの仕事") && !system.contains("memory-ops"));
    let scenes = [AuditionScene::Greeting, AuditionScene::Report, AuditionScene::Critique, AuditionScene::Recovery];
    let prompts: Vec<String> = scenes.into_iter().map(|scene| audition_prompt(scene, "ユウ", Language::Ja)).collect();
    assert!(prompts.iter().all(|prompt| prompt.starts_with("場面: ") && prompt.contains("ユウ さん")));
    assert_eq!(prompts.iter().collect::<std::collections::HashSet<_>>().len(), 4);
    assert!(audition_prompt(AuditionScene::Greeting, "Yu", Language::En).ends_with("[PASS] as they are.)"));
    assert_eq!(serde_json::to_string(&scenes).unwrap(), r#"["greeting","report","critique","recovery"]"#);
}

/// TS の normalizePersona（src/shared/lib/persona.ts）と同じ実例で、正規化の結果を確かめる
#[test]
fn normalization_matches_the_shared_examples() {
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Case {
        name: String,
        input: guild_domain::agent::Persona,
        #[serde(default)]
        repeat_instructions: Option<usize>,
        result: Option<guild_domain::agent::Persona>,
    }
    let cases: Vec<Case> =
        serde_json::from_str(include_str!("../../../../../contracts/behavior/persona.json")).unwrap();
    assert!(!cases.is_empty());
    for case in cases {
        let mut persona = case.input;
        persona.instructions = persona.instructions.repeat(case.repeat_instructions.unwrap_or(1));
        let normalized = persona.normalize().ok().map(|()| persona);
        assert_eq!(normalized, case.result, "{}", case.name);
    }
}
