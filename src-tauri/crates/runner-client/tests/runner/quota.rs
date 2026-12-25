//! 利用枠（quota）の読み取り: バックエンドごとに最新の1件を保持する。

use crate::support::{ready_client, within};

#[tokio::test]
async fn quota_read_publishes_the_latest_reading_per_backend() {
    let client = ready_client("ok.mjs").await;
    let mut quotas = client.watch_quotas();
    quotas.mark_unchanged();
    within(client.read_quotas("quota-1")).await.expect("quota succeeds");
    within(quotas.changed()).await.expect("quotas が届く");
    let readings = client.quotas();
    assert_eq!(readings.len(), 1);
    assert_eq!(readings[0].windows[0].remaining_percent, Some(18));
    within(client.read_quotas("quota-2")).await.expect("同じ値をもう一度読む");
    assert_eq!(client.quotas().len(), 1, "同じバックエンドは置き換え、人数分に増やさない");
    client.shutdown().await;
}
