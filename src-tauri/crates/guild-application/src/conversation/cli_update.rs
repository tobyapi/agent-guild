//! 「Claude Code を更新」などの更新ボタン（docs/design.md §7.2）。人間が画面のボタンを押したときのコマンドからだけ呼ぶ。
//! AI の発言が決めるのは「ボタンを出す」ことだけで、何を動かすかはバックエンドの申告とランナーのアダプタが決める。

use guild_domain::backend::{BackendInfo, CliUpdate, CliUpdateReport, CliUpdateStatus, UpdateSpec};
use guild_domain::conversation::notices;
use guild_domain::ids::{ChannelId, MessageId};
use guild_domain::locale;
use guild_domain::message::{Message, MessageKind};

use super::posting::{self, Origin};
use super::ConversationService;
use crate::error::{AppError, AppResult};
use crate::ports::RuntimeError;

impl ConversationService {
    /// その発言のボタンの更新を動かし、結果をチャットに残す。始められなかったとき（使用中・更新中）は残さない。
    /// 更新できた・すでに最新だったときのお知らせはボタンの発言への返信にして、完了の印にする（失敗なら押し直せる）
    pub async fn update_backend_cli(
        &self,
        channel_id: &ChannelId,
        message_id: &MessageId,
        backend_id: &str,
    ) -> AppResult<CliUpdateReport> {
        self.maintenance.ensure_available()?;
        let spec = self.updatable(backend_id)?;
        let language = locale::current();
        // 結果を残すまで持つ（ランナーが終わってから印が付くまでの間の二重押しも防ぐ）
        let Ok(_updating) = self.cli_update.try_lock() else {
            return Ok(report(CliUpdateStatus::Busy, notices::cli::updating(language).to_owned()));
        };
        let button = self.update_button(channel_id, message_id, &spec)?;
        let outcome = self.ports.runtime.update_cli(backend_id).await;
        let report = match outcome {
            Ok(CliUpdate::Busy) => {
                return Ok(report(CliUpdateStatus::Busy, notices::cli::in_use(language, &spec.cli)));
            }
            Ok(CliUpdate::Updated { before, after }) => {
                report(CliUpdateStatus::Updated, notices::cli::updated(language, &spec.cli, &before, &after))
            }
            Ok(CliUpdate::Latest { version }) => {
                report(CliUpdateStatus::Latest, notices::cli::latest(language, &spec.cli, &version))
            }
            Err(error) => report(CliUpdateStatus::Failed, notices::cli::failed(language, &spec.cli, &reason(error))),
        };
        if let Err(error) = self.record(&button, &report) {
            // 更新は済んでいるので、結果は画面に返す
            log::warn!("更新の結果をチャットに残せませんでした: {error}");
        }
        Ok(report)
    }

    /// 更新を申告しているバックエンドの申告
    fn updatable(&self, backend_id: &str) -> AppResult<UpdateSpec> {
        let mut backends = self.ports.runtime.backends().into_iter();
        backends
            .find(|backend: &BackendInfo| backend.id == backend_id)
            .and_then(|backend| backend.setup.update)
            .ok_or_else(unavailable)
    }

    /// 押されたボタンのある発言: そのチャンネルの、合図を書いた AI の発言で、まだ完了していないもの
    fn update_button(&self, channel: &ChannelId, id: &MessageId, spec: &UpdateSpec) -> AppResult<Message> {
        let message = self
            .ports
            .messages
            .get(id)?
            .filter(|message| {
                &message.channel_id == channel
                    && message.kind == MessageKind::Chat
                    && message.author_id.agent_id().is_some()
                    && message.content.to_ascii_lowercase().contains("```a2ui")
                    && message.content.contains(&spec.signal)
            })
            .ok_or_else(unavailable)?;
        if self.ports.messages.has_system_reply(&message)? {
            return Err(unavailable());
        }
        Ok(message)
    }

    fn record(&self, button: &Message, report: &CliUpdateReport) -> AppResult<()> {
        let done = report.status != CliUpdateStatus::Failed;
        let reply_to = done.then(|| button.id.clone());
        posting::post_reply_notice(&self.ports, &Origin::of(button), reply_to, &report.message).map(|_| ())
    }
}

fn report(status: CliUpdateStatus, message: String) -> CliUpdateReport {
    CliUpdateReport { status, message }
}

fn reason(error: RuntimeError) -> String {
    match error {
        RuntimeError::Failed(message) => message,
        RuntimeError::Cancelled => {
            locale::pick(["中断されました", "It was cancelled", "已中断", "已中斷", "중단되었습니다"]).to_owned()
        }
    }
}

fn unavailable() -> AppError {
    AppError::validation(locale::pick([
        "このボタンからは更新できません",
        "This button cannot start an update",
        "无法通过此按钮更新",
        "無法透過此按鈕更新",
        "이 버튼으로는 업데이트할 수 없습니다",
    ]))
}
