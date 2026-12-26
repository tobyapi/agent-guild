//! チャンネルでの役割のスキル: 作ったときの役割と違う役割のチャンネルでは、その役割の内蔵スキルをその返事の間だけ足す。
//! DB には書かないので、役割を戻せば消える。会話の実行と容量ゲージの両方がここを通る。

use guild_domain::agent::{Agent, Permissions};
use guild_domain::channel::Channel;
use guild_domain::ids::SkillId;
use guild_domain::skill::{find_builtin_skill, Skill, SkillSource};

use super::sources;
use crate::error::AppResult;
use crate::services::Ports;

/// channel での実行に渡すスキル: 本人のスキルの後ろに役割のスキルを足し、使えるものだけにする。
/// usable（実際に使える権限）でスキルがオフなら空
pub(crate) fn runnable_in(
    ports: &Ports,
    agent: &Agent,
    channel: &Channel,
    usable: &Permissions,
) -> AppResult<Vec<Skill>> {
    if !usable.skills {
        return Ok(Vec::new());
    }
    let mut skills = ports.skills.list_for_agent(&agent.id)?;
    let added = role_skills(agent, channel, &skills);
    skills.extend(added);
    Ok(sources::runnable(ports.library.as_ref(), &agent.name, skills))
}

/// いまの役割の内蔵スキル。作ったときの役割のままなら足さない（本人が外したスキルを戻さない）。
/// 本人に同じ name のスキルがあれば、読めないものでも内蔵で代わりにしない
fn role_skills(agent: &Agent, channel: &Channel, own: &[Skill]) -> Vec<Skill> {
    let Some(card) = agent.role_card_in(channel) else {
        return Vec::new();
    };
    if agent.default_role_card().is_some_and(|default| default.name == card.name) {
        return Vec::new();
    }
    card.builtin_skills()
        .iter()
        .filter(|name| !own.iter().any(|skill| &skill.name == *name))
        .filter_map(|name| find_builtin_skill(name))
        .map(|found| Skill {
            id: SkillId::new(format!("role:{}", found.name)),
            agent_id: agent.id.clone(),
            source: Some(SkillSource::Builtin { name: found.name.clone() }),
            name: found.name,
            description: found.description,
            body: found.body,
            problem: None,
            updated_at: 0,
        })
        .collect()
}
