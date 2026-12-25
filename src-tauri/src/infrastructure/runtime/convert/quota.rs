//! runner-client の利用枠の型 → guild-domain の型（同じ JSON。値の変換はしない）。

use guild_domain::backend::{QuotaPeriod, QuotaReading, QuotaScope, QuotaState, QuotaTokens, QuotaWindow};
use runner_client as runner;

pub(in crate::infrastructure::runtime) fn quota(reading: runner::QuotaReading) -> QuotaReading {
    QuotaReading {
        backend: reading.backend,
        account: reading.account,
        state: state(reading.state),
        detail: reading.detail,
        plan: reading.plan,
        windows: reading.windows.into_iter().map(window).collect(),
        tokens: reading.tokens.map(tokens),
        observed_at: reading.observed_at,
    }
}

fn state(state: runner::QuotaState) -> QuotaState {
    match state {
        runner::QuotaState::Ok => QuotaState::Ok,
        runner::QuotaState::Unknown => QuotaState::Unknown,
        runner::QuotaState::Local => QuotaState::Local,
        runner::QuotaState::NeedsAuth => QuotaState::NeedsAuth,
        runner::QuotaState::Unsupported => QuotaState::Unsupported,
        runner::QuotaState::Error => QuotaState::Error,
    }
}

fn window(window: runner::QuotaWindow) -> QuotaWindow {
    QuotaWindow {
        period: match window.period {
            runner::QuotaPeriod::FiveHour => QuotaPeriod::FiveHour,
            runner::QuotaPeriod::Daily => QuotaPeriod::Daily,
            runner::QuotaPeriod::Weekly => QuotaPeriod::Weekly,
            runner::QuotaPeriod::Monthly => QuotaPeriod::Monthly,
            runner::QuotaPeriod::Other => QuotaPeriod::Other,
        },
        label: window.label,
        remaining_percent: window.remaining_percent,
        resets_at: window.resets_at,
        limited: window.limited,
    }
}

fn tokens(tokens: runner::QuotaTokens) -> QuotaTokens {
    QuotaTokens {
        scope: match tokens.scope {
            runner::QuotaScope::SinceStart => QuotaScope::SinceStart,
            runner::QuotaScope::Today => QuotaScope::Today,
            runner::QuotaScope::Lifetime => QuotaScope::Lifetime,
        },
        input_tokens: tokens.input_tokens,
        output_tokens: tokens.output_tokens,
        total_tokens: tokens.total_tokens,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_pass_through_unchanged() {
        let json = serde_json::json!({
            "backend": "codex", "account": "codex:desktop", "state": "ok", "detail": "", "plan": "plus",
            "windows": [{ "period": "weekly", "label": "", "remainingPercent": 18, "resetsAt": 1799031600000_i64, "limited": false }],
            "tokens": { "scope": "today", "inputTokens": null, "outputTokens": null, "totalTokens": 120000 },
            "observedAt": 1798765200000_i64
        });
        let reading: runner::QuotaReading = serde_json::from_value(json.clone()).unwrap();
        assert_eq!(serde_json::to_value(quota(reading)).unwrap(), json);
    }
}
