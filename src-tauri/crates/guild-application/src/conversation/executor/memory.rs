//! 返答に付いた記憶操作の後始末。記憶はアプリが仲介するので、ファイルの権限に関係なく全員が使える。
//! 記憶を拒否したときも投稿や決着は止めない。注記に操作内容や対象 ID を載せない。
use super::super::posting::{self, Origin};
use crate::services::Ports;
use guild_domain::agent::Agent;
use guild_domain::conversation::JobSpec;
use guild_domain::locale;
use guild_domain::memory::{Op, Problem};

pub(super) type Batch = Result<Vec<Op>, Problem>;

/// wrote は記憶操作が付いていたか（保存できたら、開いている手帳と黒板に知らせる）
pub(super) fn after_publish(ports: &Ports, agent: &Agent, origin: &Origin, saved: Result<bool, Problem>, wrote: bool) {
    if wrote && saved.is_ok() {
        ports.events.memory_changed(Some(&agent.id), Some(&origin.channel_id));
    }
    let problem = match saved {
        Ok(false) => return,
        Ok(true) => {
            let export = ports
                .messages
                .generated_memory(&agent.id)
                .and_then(|body| ports.workspace.write_generated_memory(&agent.id, &body));
            if export.is_ok() {
                return;
            }
            Problem::Export
        }
        Err(problem) => problem,
    };
    if let Err(error) = posting::post_notice(ports, origin, &note(agent, problem)) {
        log::warn!("記憶の注記を保存できませんでした: {error}");
    }
}

pub(super) fn note_unpublished(ports: &Ports, job: &JobSpec, agent: &Agent, problem: Problem) {
    if let Some(root_id) = &job.root_id {
        let origin = Origin { channel_id: job.channel_id.clone(), root_id: root_id.clone(), depth: job.depth };
        after_publish(ports, agent, &origin, Err(problem), false);
    } else if let Err(error) = posting::post_system(ports, &job.channel_id, &note(agent, problem)) {
        log::warn!("記憶の注記を保存できませんでした: {error}");
    }
}

fn note(agent: &Agent, problem: Problem) -> String {
    let message = locale::pick(match problem {
        Problem::Format => [
            "記憶操作の書式または組み合わせが不正なため無視しました。",
            "Ignored invalid or incompatible memory operations.",
            "已忽略格式或组合无效的记忆操作。",
            "已忽略格式或組合無效的記憶操作。",
            "형식 또는 조합이 잘못된 기억 작업을 무시했습니다.",
        ],
        Problem::WithPass => [
            "無回答（PASS）や相槌と併用できないため、記憶操作を無視しました。",
            "Ignored memory operations because they cannot accompany a pass or reaction.",
            "记忆操作不能与不回复（PASS）或表情回应同时使用，已忽略。",
            "記憶操作不能與不回覆（PASS）或表情回應同時使用，已忽略。",
            "무응답(PASS)이나 이모지 반응과 함께 사용할 수 없어 기억 작업을 무시했습니다.",
        ],
        Problem::Denied => [
            "この発言には記憶操作を付けられないため無視しました。",
            "Ignored memory operations because this message cannot carry them.",
            "此发言不能附带记忆操作，已忽略。",
            "此發言不能附帶記憶操作，已忽略。",
            "이 발언에는 기억 작업을 붙일 수 없어 무시했습니다.",
        ],
        Problem::Missing => [
            "対象の記憶が見つからず、記憶の変更を取り消しました。",
            "Memory unavailable. Memory changes were rolled back.",
            "找不到目标记忆，已撤销记忆更改。",
            "找不到目標記憶，已撤銷記憶變更。",
            "대상 기억을 찾을 수 없어 기억 변경을 취소했습니다.",
        ],
        Problem::Full => [
            "刻印の容量を超えるため記憶の変更を取り消しました。",
            "Pinned memory limit exceeded. Memory changes were rolled back.",
            "固定记忆已超限，已撤销记忆更改。",
            "固定記憶已超限，已撤銷記憶變更。",
            "고정 기억 한도를 초과하여 기억 변경을 취소했습니다.",
        ],
        Problem::Storage => [
            "記憶の変更を保存できませんでした。",
            "Could not save memory changes.",
            "无法保存记忆更改。",
            "無法儲存記憶變更。",
            "기억 변경을 저장하지 못했습니다.",
        ],
        Problem::Export => [
            "記憶は保存しましたが MEMORY.generated.md を更新できませんでした。",
            "Memory saved. Could not update MEMORY.generated.md.",
            "已保存记忆，但无法更新 MEMORY.generated.md。",
            "已儲存記憶，但無法更新 MEMORY.generated.md。",
            "기억을 저장했지만 MEMORY.generated.md를 업데이트하지 못했습니다.",
        ],
    });
    format!("{}　{message}", agent.name)
}
