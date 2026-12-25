//! A2UI の質問候補と、選択肢での人間の回答。
use guild_domain::author::Author;
use guild_domain::conversation::{route_human_message, ResponderHistory, RoutingContext};
use guild_domain::ids::{ChannelId, MessageId};
use guild_domain::locale;
use guild_domain::message::{normalize_human_content, Message, MessageKind};

use super::{posting, ConversationService, Origin, MESSAGE_PAGE_DEFAULT, MESSAGE_PAGE_MAX};
use crate::error::{AppError, AppResult};

impl ConversationService {
    pub fn list_choice_activity(
        &self,
        before_seq: Option<i64>,
        legacy_before_ms: i64,
        limit: Option<u32>,
    ) -> AppResult<Vec<Message>> {
        let limit = limit.unwrap_or(MESSAGE_PAGE_DEFAULT).clamp(1, MESSAGE_PAGE_MAX);
        self.ports.messages.list_choice_activity(before_seq, legacy_before_ms, limit as usize)
    }

    pub fn send_choice_answer(
        &self,
        channel_id: &ChannelId,
        question_id: &MessageId,
        label: &str,
    ) -> AppResult<Message> {
        self.maintenance.ensure_available()?;
        let channel = posting::require_channel(&self.ports, channel_id)?;
        let question = self
            .ports
            .messages
            .get(question_id)?
            .filter(|message| {
                &message.channel_id == channel_id
                    && message.seq > channel.history_after_seq
                    && message.kind == MessageKind::Chat
                    && message.content.to_ascii_lowercase().contains("a2ui")
            })
            .ok_or_else(unavailable)?;
        let author_id = question.author_id.agent_id().ok_or_else(unavailable)?;
        let agents = self.ports.agents.list()?;
        let author = agents
            .iter()
            .find(|agent| &agent.id == author_id && agent.deleted_at.is_none())
            .filter(|agent| channel.has_agent(&agent.id))
            .ok_or_else(unavailable)?;

        // 画面側で A2UI の構造とラベルの一致を確認する。宛先は投稿者 ID から決める。
        let content = normalize_human_content(&format!("@{} {label}", author.name), false)?;
        let mut new = posting::new_root(
            &self.ports,
            channel_id,
            Author::Human,
            content,
            MessageKind::Chat,
            vec![author.id.clone()],
        );
        new.reply_to_id = Some(question_id.clone());
        let (message, inserted) =
            self.ports.messages.publish_choice_answer(new, question_id)?.ok_or_else(unavailable)?;
        if inserted {
            self.ports.events.message_created(&message);
            let ready = posting::ready_backends(&self.ports);
            let ctx = RoutingContext {
                channel: &channel,
                agents: &agents,
                ready_backends: &ready,
                history: ResponderHistory::default(),
            };
            self.dispatcher.dispatch(route_human_message(&message, &ctx), Origin::of(&message));
        }
        Ok(message)
    }
}

fn unavailable() -> AppError {
    AppError::validation(locale::pick([
        "この質問には回答できません",
        "This question cannot be answered",
        "无法回答此问题",
        "無法回答此問題",
        "이 질문에는 답변할 수 없습니다",
    ]))
}
