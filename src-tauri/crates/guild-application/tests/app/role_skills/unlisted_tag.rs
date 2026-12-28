//! 役割表にないタグ（旧版の自由な肩書き）の人の、チャンネルでの役割のスキル。作ったときの役割がないので、
//! どの役割のチャンネルでも、その役割の内蔵スキルをその返事の間だけ足す。

use guild_application::AppError;
use guild_domain::agent::AgentInput;

use super::{input, request_for, TestApp};

#[tokio::test]
async fn an_agent_with_an_unlisted_tag_borrows_the_skills_of_each_channel_role() {
    for tags in [
        vec!["見習い".to_owned()],
        vec!["見習い".to_owned(), "専門家".to_owned()],
        vec!["発案者".to_owned()],
        Vec::new(),
    ] {
        let app = TestApp::new();
        let draft = AgentInput { tags: tags.clone(), ..input("worker", "担当") };
        let agent = app.services.agents.create(draft).unwrap();
        assert!(app.services.skills.list(&agent.id).unwrap().is_empty(), "{tags:?}: 作成で足す役割のスキルはない");
        let (here, there) = (app.channel("相談", &[&agent]), app.channel("作業", &[&agent]));
        for (role, expected) in [
            (None, vec![]),
            (Some("role-expert"), vec!["universal-critique"]),
            (Some("role-manager"), vec!["universal-manager", "reflection", "eli5"]),
            (Some("role-worker"), vec![]),
            (None, vec![]),
        ] {
            app.services.channels.set_role(&here.id, &agent.id, role).unwrap();
            let request = request_for(&app, &agent, &here).await;
            let names: Vec<_> = request.skills.iter().map(|skill| skill.name.as_str()).collect();
            assert_eq!(names, expected, "{tags:?} {role:?}");
            assert_eq!(request.permissions, agent.permissions, "{role:?}: 権限は本人のまま");
            let elsewhere = request_for(&app, &agent, &there).await;
            assert!(elsewhere.skills.is_empty(), "{tags:?} {role:?}: 別のチャンネルには足さない");
        }
        assert!(app.store.skills.lock().is_empty(), "{tags:?}: 保存しない");
        let retired = app.services.channels.set_role(&here.id, &agent.id, Some("role-ideator"));
        assert!(matches!(retired, Err(AppError::Validation(_))), "いまは無い役割は選べない");
    }
}
