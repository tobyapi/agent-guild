//! 人間のリアクション（発言の足元の相槌）。振り分けは起こさず、同じ発言には1つだけ持てる。
use guild_domain::author::MemberId;
use guild_domain::conversation::is_reaction_emoji;
use guild_domain::error::ValidationError;
use guild_domain::ids::MessageId;
use guild_domain::locale;
use guild_domain::message::Message;

use super::ConversationService;
use crate::error::{subject, AppError, AppResult};

impl ConversationService {
    /// emoji が None なら外す。付け直した発言を返し、message-updated でも知らせる
    pub fn react(&self, message_id: &MessageId, emoji: Option<&str>) -> AppResult<Message> {
        self.maintenance.ensure_available()?;
        if emoji.is_some_and(|emoji| !is_reaction_emoji(emoji)) {
            return Err(AppError::Validation(ValidationError::on("emoji", unsupported())));
        }
        let updated = self
            .ports
            .messages
            .react(message_id, &MemberId::Human, emoji, None)?
            .ok_or_else(|| AppError::NotFound(subject::message()))?;
        self.ports.events.message_updated(&updated);
        Ok(updated)
    }
}

fn unsupported() -> &'static str {
    locale::pick([
        "このリアクションは使えません",
        "This reaction is not available",
        "无法使用此回应",
        "無法使用此回應",
        "이 반응은 사용할 수 없습니다",
    ])
}
