//! 試験用の表情の差分と、表情シートの切り出し。
use std::path::{Path, PathBuf};

use guild_application::ports::{ExpressionRepository, ExpressionSheets};
use guild_application::AppResult;
use guild_domain::agent::{AgentExpressions, ExpressionSlot};
use guild_domain::ids::AgentId;

use super::store::MemoryStore;

impl ExpressionRepository for MemoryStore {
    fn list(&self, agent: &AgentId) -> AppResult<AgentExpressions> {
        Ok(self.expressions.lock().get(agent).cloned().unwrap_or_default())
    }

    fn set(&self, agent: &AgentId, slot: ExpressionSlot, image: Option<&str>) -> AppResult<()> {
        let mut all = self.expressions.lock();
        let mine = all.entry(agent.clone()).or_default();
        match image {
            Some(image) => mine.insert(slot, image.to_owned()),
            None => mine.remove(&slot),
        };
        Ok(())
    }

    fn replace(&self, agent: &AgentId, expressions: &AgentExpressions) -> AppResult<()> {
        self.expressions.lock().insert(agent.clone(), expressions.clone());
        Ok(())
    }
}

/// 画像のアバターだけ見本を置いたことにし、切り出しは5つの表情を返す
#[derive(Default)]
pub struct FakeSheets;

impl ExpressionSheets for FakeSheets {
    fn stage(&self, avatar: &str, dir: &Path) -> AppResult<Option<PathBuf>> {
        Ok(avatar.starts_with("data:image/").then(|| dir.join("avatar.png")))
    }

    fn slice(&self, _sheet: &Path) -> AppResult<AgentExpressions> {
        Ok(ExpressionSlot::ALL
            .into_iter()
            .map(|slot| (slot, format!("data:image/png;base64,{}", slot.as_str())))
            .collect())
    }
}
