//! インメモリのリポジトリ（発言・割り振り・スキル・プロフィール・枠・meta）。

mod messages;
mod runs;

use guild_application::ports::{
    DelegationRepository, FrameRepository, GuildStateRepository, ProfileRepository, SkillRepository,
};
use guild_application::AppResult;
use guild_domain::delegation::{Delegation, SubtaskStatus};
use guild_domain::frame::CustomFrame;
use guild_domain::ids::{AgentId, ChannelId, DelegationId, SkillId};
use guild_domain::profile::Profile;
use guild_domain::skill::Skill;

use super::store::MemoryStore;

impl DelegationRepository for MemoryStore {
    fn insert(&self, delegation: &Delegation) -> AppResult<()> {
        self.delegations.lock().push(delegation.clone());
        Ok(())
    }
    fn update(&self, delegation: &Delegation) -> AppResult<()> {
        let mut delegations = self.delegations.lock();
        if let Some(slot) = delegations.iter_mut().find(|d| d.id == delegation.id) {
            *slot = delegation.clone();
        }
        Ok(())
    }
    fn get(&self, id: &DelegationId) -> AppResult<Option<Delegation>> {
        Ok(self.delegations.lock().iter().find(|d| &d.id == id).cloned())
    }
    fn list(&self, channel: &ChannelId, limit: usize) -> AppResult<Vec<Delegation>> {
        let delegations = self.delegations.lock();
        let matching: Vec<Delegation> = delegations.iter().filter(|d| &d.channel_id == channel).cloned().collect();
        Ok(matching[matching.len().saturating_sub(limit)..].to_vec())
    }
    fn cancel_unfinished(&self, now: i64) -> AppResult<usize> {
        let mut delegations = self.delegations.lock();
        let unfinished = delegations.iter_mut().filter(|d| d.status.is_open());
        Ok(unfinished.map(|d| d.cancel(now)).filter(|changed| *changed).count())
    }
}

/// サブタスクの状態の並び（テストの比較用）
pub fn statuses(delegation: &Delegation) -> Vec<SubtaskStatus> {
    delegation.subtasks.iter().map(|subtask| subtask.status).collect()
}

impl SkillRepository for MemoryStore {
    fn list_for_agent(&self, agent: &AgentId) -> AppResult<Vec<Skill>> {
        Ok(self.skills.lock().iter().filter(|s| &s.agent_id == agent).cloned().collect())
    }
    fn get(&self, id: &SkillId) -> AppResult<Option<Skill>> {
        Ok(self.skills.lock().iter().find(|s| &s.id == id).cloned())
    }
    fn upsert(&self, skill: &Skill) -> AppResult<()> {
        let mut skills = self.skills.lock();
        skills.retain(|s| s.id != skill.id);
        skills.push(skill.clone());
        Ok(())
    }
    fn delete(&self, id: &SkillId) -> AppResult<()> {
        self.skills.lock().retain(|s| &s.id != id);
        Ok(())
    }
    fn delete_for_agent(&self, agent: &AgentId) -> AppResult<()> {
        self.skills.lock().retain(|s| &s.agent_id != agent);
        Ok(())
    }
}

impl ProfileRepository for MemoryStore {
    fn get(&self) -> AppResult<Profile> {
        let profile = self.profile.lock().clone().unwrap_or_default();
        self.interrupt();
        Ok(profile)
    }
    fn set(&self, profile: &Profile) -> AppResult<()> {
        *self.profile.lock() = Some(profile.clone());
        Ok(())
    }
    fn clear_frame(&self, frame_id: &str) -> AppResult<()> {
        self.interrupt();
        self.profile.lock().iter_mut().filter(|me| me.frame == frame_id).for_each(|me| me.frame.clear());
        Ok(())
    }
}

impl FrameRepository for MemoryStore {
    fn list(&self) -> AppResult<Vec<CustomFrame>> {
        Ok(self.frames.lock().clone())
    }
    fn get(&self, id: &str) -> AppResult<Option<CustomFrame>> {
        Ok(self.frames.lock().iter().find(|frame| frame.id == id).cloned())
    }
    fn insert(&self, frame: &CustomFrame) -> AppResult<()> {
        self.frames.lock().push(frame.clone());
        Ok(())
    }
    fn delete(&self, id: &str) -> AppResult<()> {
        self.frames.lock().retain(|frame| frame.id != id);
        Ok(())
    }
}

impl GuildStateRepository for MemoryStore {
    fn seeded(&self) -> AppResult<bool> {
        Ok(*self.seeded.lock())
    }
    fn guild(&self) -> AppResult<guild_domain::guild::GuildProfile> {
        Ok(self.guild.lock().clone())
    }
    fn save_guild(&self, guild: &guild_domain::guild::GuildProfile) -> AppResult<()> {
        *self.guild.lock() = guild.clone();
        Ok(())
    }
    fn interrupted_jobs(&self) -> AppResult<Vec<guild_application::ports::InterruptedJob>> {
        Ok(self.interrupted.lock().clone())
    }
    fn replace_interrupted(&self, jobs: &[guild_application::ports::InterruptedJob]) -> AppResult<()> {
        *self.interrupted.lock() = jobs.to_vec();
        Ok(())
    }
    fn claim_notification(&self, message: &str) -> AppResult<bool> {
        if *self.reject_notification_receipts.lock() {
            return Err(guild_application::AppError::Storage("receipt unavailable".into()));
        }
        Ok(self.receipts.lock().insert(message.into()))
    }
}
