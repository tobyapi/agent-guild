//! 定期の仕事（design.md §10）: 30秒ごとに自発活動の判定（AutonomyService::tick）と、記憶の沈降の確認を呼ぶ。

use std::sync::Arc;
use std::time::Duration;

use guild_application::autonomy::AutonomyService;
use guild_application::memory::MemoryService;
use guild_application::ports::{Clock, Spawner};
use tokio::time::{interval_at, Instant, MissedTickBehavior};

pub const TICK_INTERVAL: Duration = Duration::from_secs(30);

pub fn start(autonomy: AutonomyService, memory: MemoryService, clock: Arc<dyn Clock>, spawner: &dyn Spawner) {
    spawner.spawn(Box::pin(async move {
        let mut ticks = interval_at(Instant::now() + TICK_INTERVAL, TICK_INTERVAL);
        ticks.set_missed_tick_behavior(MissedTickBehavior::Delay);
        loop {
            ticks.tick().await;
            let now = clock.now_ms();
            if let Err(error) = memory.sweep_if_due(now) {
                log::warn!("記憶の整理に失敗しました: {error}");
            }
            match autonomy.tick(now).await {
                Ok(0) => {}
                Ok(count) => log::info!("自発活動を {count} 件積みました"),
                Err(error) => log::warn!("自発活動の判定に失敗しました: {error}"),
            }
        }
    }));
}
