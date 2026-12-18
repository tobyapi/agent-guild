//! 全体設定のうちプロンプトに入るもの（共通指示・表現の豊かさ）の保存と、実行時の読み直し。
//! 保存に成功した内容を次の実行から使用する。
use std::sync::Arc;

use guild_domain::prompt::{
    build_system_prompt_with_settings, measure, validate_global_instructions, PromptContext, PromptGauge,
};
use guild_domain::voice::Expressiveness;

use crate::ports::SettingsStore;
use crate::AppResult;

#[derive(Clone)]
pub struct GlobalInstructionsService {
    settings: Arc<dyn SettingsStore>,
}

impl GlobalInstructionsService {
    pub fn new(settings: Arc<dyn SettingsStore>) -> Self {
        Self { settings }
    }

    pub fn get(&self) -> AppResult<String> {
        Ok(self.settings.load()?.global_instructions)
    }

    pub fn set(&self, instructions: String) -> AppResult<()> {
        validate_global_instructions(&instructions)?;
        self.settings.update(Box::new(move |settings| settings.global_instructions = instructions))
    }

    pub fn expressiveness(&self) -> AppResult<Expressiveness> {
        Ok(self.settings.load()?.expressiveness.unwrap_or_default())
    }

    pub fn set_expressiveness(&self, level: Expressiveness) -> AppResult<()> {
        self.settings.update(Box::new(move |settings| settings.expressiveness = Some(level)))
    }

    pub fn apply(&self, ctx: &PromptContext<'_>) -> String {
        build_system_prompt_with_settings(ctx, &self.usable_instructions(), self.usable_expressiveness())
    }

    /// いまの全体設定で組み立てたシステムプロンプトの占有量
    pub fn gauge(&self, ctx: &PromptContext<'_>) -> PromptGauge {
        measure(ctx, &self.usable_instructions(), self.usable_expressiveness())
    }

    /// 読めなければ標準として実行を続ける
    pub fn usable_expressiveness(&self) -> Expressiveness {
        self.expressiveness().unwrap_or_else(|error| {
            log::warn!("表現の豊かさを読めないので、標準として実行を続けます: {error}");
            Expressiveness::default()
        })
    }

    fn usable_instructions(&self) -> String {
        match self.get().and_then(|instructions| {
            validate_global_instructions(&instructions)?;
            Ok(instructions)
        }) {
            Ok(instructions) => instructions,
            Err(error) => {
                log::warn!("共通の指示を適用せずに実行を続けます: {error}");
                String::new()
            }
        }
    }
}
