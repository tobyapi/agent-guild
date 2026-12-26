//! チャンネルでの役割のスキル: 作ったときの役割と違うチャンネルだけ、その返事の間だけ足す（DB は変えない）。

use guild_application::ports::RuntimeRequest;
use guild_domain::agent::{Agent, AgentInput, Permissions};
use guild_domain::channel::Channel;
use guild_domain::ids::SkillId;
use guild_domain::skill::{find_builtin_skill, LibraryAddMode, Skill, SkillInput, SkillSource};

use super::{input, request_for, TestApp};

const CRITIQUE: &str = "universal-critique";
const COLLABORATION: &str = "expert-collaboration";

fn move_to(app: &TestApp, channel: &Channel, agent: &Agent, role: Option<&str>) {
    let role = role.map(|role| format!("role-{role}"));
    app.services
        .channels
        .set_role(&channel.id, &agent.id, role.as_deref())
        .unwrap_or_else(|error| panic!("役割を変えられません: {error}"));
}

async fn skill_names(app: &TestApp, agent: &Agent, channel: &Channel) -> Vec<String> {
    request_for(app, agent, channel).await.skills.into_iter().map(|skill| skill.name).collect()
}

/// 指示文のスキル一覧に批評のスキルが出ているか（専門家の指示文は名前にだけ触れるので、一覧の行で見る）
fn listed(request: &RuntimeRequest) -> bool {
    request.system_prompt.contains(&format!("- {CRITIQUE}: "))
}

/// 本人のスキルとして保存する（読めないスキルは、この版にない内蔵スキルを参照させる）
fn own_skill(app: &TestApp, agent: &Agent, name: &str, broken: bool) {
    app.store.skills.lock().push(Skill {
        id: SkillId::new(format!("own-{name}")),
        agent_id: agent.id.clone(),
        name: name.to_owned(),
        description: "自分用".to_owned(),
        body: "独自の手順".to_owned(),
        source: broken.then(|| SkillSource::Builtin { name: "no-such-skill".to_owned() }),
        problem: None,
        updated_at: 1,
    });
}

#[tokio::test]
async fn the_role_skills_reach_only_the_channel_with_that_role_and_are_never_saved() {
    let app = TestApp::new();
    let agent = app.services.agents.create(input("worker", "担当")).unwrap();
    app.services
        .skills
        .save(SkillInput {
            id: None,
            agent_id: agent.id.clone(),
            name: "my-notes".into(),
            description: "自分用".into(),
            body: "独自の手順".into(),
        })
        .unwrap();
    let (here, there) = (app.channel("相談", &[&agent]), app.channel("作業", &[&agent]));
    let saved = app.store.skills.lock().clone();
    for (role, added) in [
        ("manager", vec!["universal-manager", "reflection", "eli5"]),
        ("ideator", vec!["concept-shift", "introspection"]),
        ("expert", vec![CRITIQUE]),
    ] {
        move_to(&app, &here, &agent, Some(role));
        let request = request_for(&app, &agent, &here).await;
        let names: Vec<_> = request.skills.iter().map(|skill| skill.name.as_str()).collect();
        assert_eq!(names, [vec!["my-notes"], added.clone()].concat(), "{role}: 本人のスキルの後ろに足す");
        for name in &added {
            assert!(request.system_prompt.contains(&format!("- {name}: ")), "{role}: 指示文の一覧にも出る");
        }
        assert_eq!(skill_names(&app, &agent, &there).await, ["my-notes"], "{role}: 別のチャンネルには足さない");
        assert_eq!(*app.store.skills.lock(), saved, "{role}: DB は変えない");
    }
    for role in [Some("worker"), None] {
        move_to(&app, &here, &agent, role);
        assert_eq!(skill_names(&app, &agent, &here).await, ["my-notes"], "{role:?}: 戻す・外すと消える");
    }
}

#[tokio::test]
async fn role_skills_carry_the_builtin_body_and_files() {
    let app = TestApp::new();
    let agent = app.agent("worker", "担当");
    let channel = app.channel("相談", &[&agent]);
    move_to(&app, &channel, &agent, Some("expert"));
    let builtin = find_builtin_skill(CRITIQUE).unwrap();
    let request = request_for(&app, &agent, &channel).await;
    assert_eq!(request.skills.len(), 1);
    assert_eq!((&request.skills[0].name, &request.skills[0].body), (&builtin.name, &builtin.body));
    let expected = guild_domain::skill::builtin_skill_files(CRITIQUE);
    assert_eq!(request.skills[0].files.len(), expected.len());
}

#[tokio::test]
async fn moving_to_expert_adds_only_the_critique_and_the_expert_guide_once() {
    let app = TestApp::new();
    let guide = find_builtin_skill(COLLABORATION).unwrap();
    let agent = app.services.agents.create(input("worker", "担当")).unwrap();
    let channel = app.channel("相談", &[&agent]);
    move_to(&app, &channel, &agent, Some("expert"));
    let request = request_for(&app, &agent, &channel).await;
    assert_eq!(request.skills.iter().map(|skill| skill.name.as_str()).collect::<Vec<_>>(), [CRITIQUE]);
    assert_eq!(request.system_prompt.matches(guide.body.trim_end()).count(), 1);
}

#[tokio::test]
async fn role_skills_stay_out_of_the_request_and_the_prompt_while_skills_are_off() {
    let app = TestApp::new();
    let worker = input("worker", "担当");
    let base = app.services.agents.create(worker.clone()).unwrap().permissions;
    let no_skills =
        AgentInput { name: "道具なし".into(), permissions: Some(Permissions { skills: false, ..base }), ..worker };
    let agent = app.services.agents.create(no_skills).unwrap();
    let channel = app.channel("相談", &[&agent]);
    move_to(&app, &channel, &agent, Some("expert"));
    let request = request_for(&app, &agent, &channel).await;
    assert!(!request.permissions.skills, "役割を変えても本人の権限は広がらない");
    assert!(request.skills.is_empty() && !listed(&request));

    // 本人はオンでも、使う AI がスキルに対応していなければ同じ
    let able = app.services.agents.create(input("worker", "道具あり")).unwrap();
    let room = app.channel("別の相談", &[&able]);
    move_to(&app, &room, &able, Some("expert"));
    app.runtime.backends.lock()[0].capabilities.skills = false;
    let request = request_for(&app, &able, &room).await;
    assert!(request.skills.is_empty() && !listed(&request));
}

#[tokio::test]
async fn the_agents_own_skill_of_the_same_name_wins_even_when_it_cannot_be_read() {
    for broken in [false, true] {
        let app = TestApp::new();
        let agent = app.agent("worker", "担当");
        let channel = app.channel("相談", &[&agent]);
        own_skill(&app, &agent, CRITIQUE, broken);
        move_to(&app, &channel, &agent, Some("expert"));
        let request = request_for(&app, &agent, &channel).await;
        let bodies: Vec<_> = request.skills.iter().map(|skill| skill.body.as_str()).collect();
        assert_eq!(bodies, if broken { vec![] } else { vec!["独自の手順"] }, "broken={broken}");
    }
}

#[tokio::test]
async fn a_removed_skill_does_not_come_back_in_the_role_the_agent_was_made_with() {
    let app = TestApp::new();
    let agent = app.services.agents.create(input("expert", "相談役")).unwrap();
    let channel = app.channel("相談", &[&agent]);
    let links = app.services.skills.list(&agent.id).unwrap();
    app.services.skills.delete(&links.iter().find(|skill| skill.name == CRITIQUE).unwrap().id).unwrap();
    assert!(skill_names(&app, &agent, &channel).await.is_empty(), "行のある、作ったときの役割のまま");
    move_to(&app, &channel, &agent, Some("worker"));
    assert!(skill_names(&app, &agent, &channel).await.is_empty());
    move_to(&app, &channel, &agent, Some("expert"));
    assert!(skill_names(&app, &agent, &channel).await.is_empty(), "戻しても復活しない");
}

#[tokio::test]
async fn the_gauge_counts_the_same_skills_as_the_run() {
    let app = TestApp::new();
    let draft = input("worker", "担当");
    let agent = app.services.agents.create(draft.clone()).unwrap();
    let lobby = app.channel("ロビー", &[&agent]);
    app.services.skills.add_builtin(&agent.id, "eli5", LibraryAddMode::Link).unwrap();
    app.services.skills.add_builtin(&agent.id, "character-voice", LibraryAddMode::Link).unwrap();
    own_skill(&app, &agent, "reflection", true);
    for role in [Some("worker"), Some("manager"), Some("expert"), None] {
        move_to(&app, &lobby, &agent, role);
        for supported in [true, false] {
            app.runtime.backends.lock()[0].capabilities.skills = supported;
            let used = app.services.persona.gauge(draft.clone(), Some(&agent.id)).unwrap().used;
            let request = request_for(&app, &agent, &lobby).await;
            assert_eq!(used, request.system_prompt.encode_utf16().count(), "{role:?} supported={supported}");
        }
    }
    // 違うタグが届いても、保存と同じく使わずに量る
    move_to(&app, &lobby, &agent, Some("expert"));
    let gauge = |tags: Vec<String>| {
        app.services.persona.gauge(AgentInput { tags, ..draft.clone() }, Some(&agent.id)).unwrap().used
    };
    assert_eq!(gauge(input("expert", "担当").tags), gauge(draft.tags.clone()));
}
