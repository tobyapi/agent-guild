//! 子プロセスの stdout（イベント）と stderr（ログ）を読み続けるタスク。

use std::sync::Arc;

use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::process::{ChildStderr, ChildStdout};
use tokio::sync::{oneshot, watch};

use crate::shared::Shared;
use crate::wire::{self, Event};
use crate::RunUpdate;

/// イベントを job_id ごとの待ち手へ配送する。stdout が閉じたら接続を閉じたことにする
pub(crate) async fn read_events(
    stdout: ChildStdout,
    shared: Arc<Shared>,
    ready: oneshot::Sender<wire::Ready>,
    closed: Arc<watch::Sender<bool>>,
) {
    let mut ready = Some(ready);
    for_each_line(stdout, |line| route(&shared, line.trim(), &mut ready)).await;
    closed.send_replace(true);
}

/// 子の stderr は常に読み、log に流す（読まないとパイプが詰まって子が止まる）
pub(crate) async fn log_stderr(stderr: ChildStderr) {
    for_each_line(stderr, |line| log::info!(target: "agent_runner", "{line}")).await;
}

const KEEP_CAPACITY: usize = 64 * 1024;

// 次の行を待っている間に、大きなイベント用の領域を抱え続けない。
fn reset_buffer(buffer: &mut Vec<u8>) {
    buffer.clear();
    if buffer.capacity() > KEEP_CAPACITY {
        buffer.shrink_to(KEEP_CAPACITY);
    }
}

/// 1行ずつ渡す。UTF-8 として壊れたバイトは置き換え、空行は飛ばす
async fn for_each_line(stream: impl AsyncRead + Unpin, mut handle: impl FnMut(&str)) {
    let mut reader = BufReader::new(stream);
    let mut buffer = Vec::new();
    loop {
        match reader.read_until(b'\n', &mut buffer).await {
            Ok(0) => return,
            Ok(_) => {
                let line = String::from_utf8_lossy(&buffer);
                let line = line.trim_end();
                if !line.trim_start().is_empty() {
                    handle(line);
                }
            }
            Err(error) => {
                log::warn!("ランナーの出力を読めません: {error}");
                return;
            }
        }
        reset_buffer(&mut buffer);
    }
}

fn route(shared: &Shared, line: &str, ready: &mut Option<oneshot::Sender<wire::Ready>>) {
    match wire::parse_event(line) {
        Ok(Event::Ready(event)) => match ready.take() {
            Some(ready) => {
                let _ = ready.send(event);
            }
            None => log::warn!("2回目の ready を無視しました"),
        },
        Ok(Event::Backends { backends }) => {
            shared.backends.send_replace(backends);
        }
        Ok(Event::Activity { id, detail }) => shared.jobs.update(&id, RunUpdate::Activity(detail)),
        Ok(Event::ApprovalRequested { id, request }) => shared.jobs.update(&id, RunUpdate::ApprovalRequested(request)),
        Ok(Event::ApprovalResolved { id, request_id, outcome }) => {
            shared.jobs.update(&id, RunUpdate::ApprovalResolved(request_id, outcome));
        }
        Ok(Event::Post { id, text }) => shared.jobs.update(&id, RunUpdate::Post(text)),
        Ok(Event::SkillObservation { id, name, sequence, tool_call_id }) => {
            let update = match (name, tool_call_id, sequence) {
                (Some(name), Some(call), Some(seq)) => RunUpdate::SkillRead(name, call, seq),
                (name, _, _) => RunUpdate::SkillObservation(name),
            };
            shared.jobs.update(&id, update);
        }
        Ok(Event::Usage { id, usage }) => shared.jobs.update(&id, RunUpdate::Usage(usage)),
        Ok(Event::Quota { readings }) => {
            shared.quotas.send_if_modified(|current| crate::protocol::quota::merge_quotas(current, readings));
        }
        Ok(Event::Result { id, text }) => {
            shared.jobs.finish(&id, Ok(text));
        }
        Ok(Event::Error { id: Some(id), code, message }) => {
            shared.jobs.finish(&id, Err(wire::runner_error(&code, message)));
        }
        Ok(Event::Error { id: None, code, message }) => log::warn!("ランナーのエラー（{code}）: {message}"),
        Ok(Event::Unknown) => log::debug!("未知のイベントを無視しました: {line}"),
        Err(error) => log::warn!("解釈できない行を無視しました（{error}）: {line}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn lines(input: &[u8]) -> Vec<String> {
        let mut output = Vec::new();
        for_each_line(input, |line| output.push(line.to_owned())).await;
        output
    }

    #[test]
    fn reset_releases_excess_capacity_and_reuses_small_buffers() {
        let mut buffer = vec![1; 1024 * 1024];
        reset_buffer(&mut buffer);
        assert!(buffer.is_empty());
        assert_eq!(buffer.capacity(), KEEP_CAPACITY);

        let mut small = vec![1; 32];
        let capacity = small.capacity();
        reset_buffer(&mut small);
        assert!(small.is_empty());
        assert_eq!(small.capacity(), capacity);
    }

    #[tokio::test]
    async fn large_then_small_preserves_indent_and_skips_blank_lines() {
        let large = "x".repeat(1024 * 1024);
        let input = format!("{large}\r\n\n \t\r\n  next \t\r\n");
        assert_eq!(lines(input.as_bytes()).await, [large.as_str(), "  next"]);
    }

    #[tokio::test]
    async fn consecutive_large_lines_are_delivered_in_order() {
        let expected = ["a", "b", "c"].map(|s| s.repeat(1024 * 1024));
        let input = expected.join("\n") + "\n";
        assert_eq!(lines(input.as_bytes()).await, expected);
    }

    #[tokio::test]
    async fn utf8_spanning_reader_boundary_is_intact() {
        let text = "x".repeat(8191) + "あ";
        let input = format!("{text}\n");
        assert_eq!(lines(input.as_bytes()).await, [text]);
    }

    #[tokio::test]
    async fn eof_without_newline_and_invalid_utf8() {
        assert_eq!(lines(b"first\nlast\xff \t").await, ["first", "last\u{fffd}"]);
    }

    #[tokio::test]
    #[ignore = "manual comparison of buffer policies"]
    async fn measure_reader_buffer() {
        use std::time::Instant;

        let input = "x".repeat(1024 * 1024) + "\n" + &"small\n".repeat(10_000);
        for trial in 0..5 {
            for shrink in [trial % 2 == 1, trial % 2 == 0] {
                let mut reader = BufReader::new(input.as_bytes());
                let mut buffer = Vec::new();
                let (mut peak, mut count) = (0, 0);
                let start = Instant::now();
                loop {
                    if !shrink {
                        buffer.clear();
                    }
                    if reader.read_until(b'\n', &mut buffer).await.unwrap() == 0 {
                        break;
                    }
                    peak = peak.max(buffer.capacity());
                    let line = String::from_utf8_lossy(&buffer);
                    let line = line.trim_end();
                    if !line.trim_start().is_empty() {
                        std::hint::black_box(line);
                        count += 1;
                    }
                    if shrink {
                        reset_buffer(&mut buffer);
                    }
                }
                let rate = f64::from(count) / start.elapsed().as_secs_f64();
                assert_eq!(count, 10_001);
                println!(
                    "trial={trial} shrink={shrink} peak={peak} final={} lines_per_sec={rate:.0}",
                    buffer.capacity()
                );
            }
        }
    }
}
