//! 表情の差分のポート: 保存（SQLite）と、表情シートの切り出し（画像の処理）。

use std::path::{Path, PathBuf};

use guild_domain::agent::{AgentExpressions, ExpressionSlot};
use guild_domain::ids::AgentId;

use crate::error::AppResult;

pub trait ExpressionRepository: Send + Sync {
    fn list(&self, agent: &AgentId) -> AppResult<AgentExpressions>;
    /// image が None ならそのスロットを消す
    fn set(&self, agent: &AgentId, slot: ExpressionSlot, image: Option<&str>) -> AppResult<()>;
    /// そのエージェントの表情をまとめて入れ替える
    fn replace(&self, agent: &AgentId, expressions: &AgentExpressions) -> AppResult<()>;
}

pub trait ExpressionSheets: Send + Sync {
    /// アバターが画像（data URL）なら、描くときの見本として dir に PNG で置き、そのパスを返す。絵文字なら None
    fn stage(&self, avatar: &str, dir: &Path) -> AppResult<Option<PathBuf>>;
    /// 描かれた表情シート（3列×2行）を升目ごとに切り出し、スロットごとの data URL にする
    fn slice(&self, sheet: &Path) -> AppResult<AgentExpressions>;
}
