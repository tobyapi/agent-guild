use guild_domain::skill::{LibraryAddMode, SkillInput};
use guild_domain::voice::{mode_card, runtime_guide, voice_modes};

use super::{input, ready_backend, request_for, TestApp};

const SKILL: &str = "character-voice";
// 日本語の「冷静沈着」「フランクな丁寧語」を選んで保存した本文。
const PERSONALITY: &str = "状況が混乱しても動じず、事実を整理して落ち着いて判断する。感情より事実を優先する。";
const TONE: &str = "です・ます調だが堅すぎず、親しみのある話し方。「〜ですね！」「〜してみました」をよく使う。";

#[tokio::test]
async fn selected_persona_and_cards_reach_the_runtime_in_order() {
    let selected = ["o24l", "mivg", "hs0y"];
    let cards: Vec<_> = selected
        .iter()
        .map(|id| mode_card(voice_modes().iter().find(|mode| mode.id == *id).unwrap()).trim_end())
        .collect();
    let full_voice = cards.join("\n\n");
    for backend in ["claude", "codex", "grok", "muse", "ollama", "deepseek", "gemini"] {
        let app = TestApp::new();
        *app.runtime.backends.lock() = vec![ready_backend(backend)];
        let mut draft = input("worker", "ミナ");
        draft.backend = backend.to_owned();
        draft.personality = PERSONALITY.to_owned();
        draft.tone = TONE.to_owned();
        draft.voice.styles = selected.map(str::to_owned).to_vec();
        let agent = app.services.agents.create(draft.clone()).unwrap();
        let channel = app.channel("検証", &[&agent]);
        app.services.skills.add_builtin(&agent.id, SKILL, LibraryAddMode::Link).unwrap();

        let request = request_for(&app, &agent, &channel).await;
        assert_eq!(request.backend, backend);
        let prompt = &request.system_prompt;
        let personality = prompt.find(&format!("- 性格: {PERSONALITY}\n")).unwrap();
        let tone = prompt.find(&format!("- 口調: {TONE}\n")).unwrap();
        let first_card = prompt.find(&full_voice).unwrap();
        assert!(personality < tone && tone < first_card);
        assert_eq!(prompt.matches(runtime_guide().trim_end()).count(), 1);
        assert!(request.skills.iter().all(|skill| skill.name != SKILL));
        assert!(!prompt.contains(SKILL));
        for mode in voice_modes() {
            assert_eq!(
                prompt.matches(mode_card(mode).trim_end()).count(),
                usize::from(selected.contains(&mode.id.as_str()))
            );
        }
        if backend == "codex" {
            println!("--- 選択済みの設定 ---\n{prompt}--- 終わり ---");
        }

        let edited = "初対面では状況を尋ねる。\n分からないことは確認する。";
        draft.personality = edited.to_owned();
        draft.tone.clear();
        draft.voice.styles.clear();
        let agent = app.services.agents.update(&agent.id, draft).unwrap();
        let request = request_for(&app, &agent, &channel).await;
        let prompt = &request.system_prompt;
        assert!(prompt.contains(&format!("- 性格: {edited}\n")));
        assert!(!prompt.contains(PERSONALITY));
        assert!(!prompt.lines().any(|line| line.starts_with("- 口調:")));
        assert!(prompt.contains("基本の性格・口調で応答してください"));
        assert_eq!(prompt.matches(runtime_guide().trim_end()).count(), 1);
        assert!(voice_modes().iter().all(|mode| !prompt.contains(mode_card(mode).trim_end())));
        assert!(request.skills.iter().all(|skill| skill.name != SKILL));
        if backend == "codex" {
            println!("--- 編集済み・文体未選択 ---\n{prompt}--- 終わり ---");
        }
    }
}

#[tokio::test]
async fn catalog_copies_do_not_ship_but_custom_skills_still_do() {
    let app = TestApp::new();
    let agent = app.agent("worker", "ミナ");
    let channel = app.channel("検証", &[&agent]);
    let copy = app.services.skills.add_builtin(&agent.id, SKILL, LibraryAddMode::Copy).unwrap();
    let custom = SkillInput {
        id: Some(copy.id),
        agent_id: agent.id.clone(),
        name: "voice-guide-copy".to_owned(),
        description: copy.description,
        body: copy.body,
    };
    app.services.skills.save(custom.clone()).unwrap();
    let request = request_for(&app, &agent, &channel).await;
    assert!(!request.system_prompt.contains("voice-guide-copy"));
    assert!(!request.system_prompt.lines().any(|line| line.starts_with("- 性格:") || line.starts_with("- 口調:")));
    assert!(request.skills.is_empty());

    let legacy = "# キャラクターの会話\n\n[27文体の一覧](references/catalog.md)から文体を選ぶ。";
    app.services.skills.save(SkillInput { body: legacy.to_owned(), ..custom.clone() }).unwrap();
    let request = request_for(&app, &agent, &channel).await;
    assert!(request.skills.is_empty());

    let modified = "返答の文末には署名を入れる。";
    app.services.skills.save(SkillInput { name: SKILL.to_owned(), body: modified.to_owned(), ..custom }).unwrap();
    let request = request_for(&app, &agent, &channel).await;
    assert_eq!(request.skills.len(), 1);
    assert_eq!(request.skills[0].body, modified);

    let mut draft = input("worker", &agent.name);
    draft.tone = "要点は短い常体で話す。\n引用は原文のままにする。".to_owned();
    let agent = app.services.agents.update(&agent.id, draft.clone()).unwrap();
    let request = request_for(&app, &agent, &channel).await;
    assert!(request.system_prompt.contains(&format!("- 口調: {}\n", draft.tone)));
    assert!(!request.system_prompt.lines().any(|line| line.starts_with("- 性格:")));
}
