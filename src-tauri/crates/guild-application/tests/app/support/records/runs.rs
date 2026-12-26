//! インメモリのリポジトリ（1回の実行ごとの記録）: スキルの記録の打ち切りと、統計の計測。

use guild_application::ports::{SkillRecordRepository, StatisticsRepository};
use guild_application::{AppError, AppResult};
use guild_domain::ids::ChannelId;
use guild_domain::statistics::{ChannelStatistics, RunMeasurement};

use crate::support::store::MemoryStore;

impl SkillRecordRepository for MemoryStore {
    fn truncate(&self, job_id: &str, _channel: &ChannelId) -> AppResult<()> {
        if std::mem::take(&mut *self.reject_next_cutoff.lock()) {
            return Err(AppError::Storage("injected cutoff failure".into()));
        }
        self.skill_cutoffs.lock().push(job_id.into());
        Ok(())
    }
    fn is_truncated(&self, job_id: &str) -> AppResult<bool> {
        Ok(self.skill_cutoffs.lock().iter().any(|id| id == job_id))
    }
}

impl StatisticsRepository for MemoryStore {
    fn record_run(&self, run: &RunMeasurement) -> AppResult<()> {
        self.measurements.lock().push(run.clone());
        Ok(())
    }

    fn for_channel(&self, _channel: &ChannelId) -> AppResult<ChannelStatistics> {
        Ok(ChannelStatistics::default())
    }
}
