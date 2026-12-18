import { useId } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { PromptGauge } from '@/shared/types/domain';
import { tPersona } from '../../../i18n/persona';
import type { AgentDraft } from '../../../model/draft';
import { gaugeNumber, gaugeView } from '../../../model/promptGauge';
import type { GaugeState } from '../../../model/promptGauge';
import { usePromptGauge } from './usePromptGauge';
import styles from './PromptGaugeMeter.module.css';

export interface PromptGaugeMeterProps {
  draft: AgentDraft;
  /** 編集中のエージェント（新規作成中は null） */
  agentId: string | null;
}

interface FrameProps {
  state: GaugeState;
  busy: boolean;
  /** 見出しの右に出す量（量れていないあいだは、その旨） */
  value: string;
  /** 読み上げる内容 */
  text: string;
  limit: number;
  now: number;
  otherPercent: number;
  personaPercent: number;
  children?: ReactNode;
}

/** ゲージの枠: 見出しと量・2色の帯・下の注記 */
function GaugeFrame({ state, busy, value, text, limit, now, otherPercent, personaPercent, children }: FrameProps) {
  const id = useId();
  const widths = { '--gauge-other': `${otherPercent}%`, '--gauge-persona': `${personaPercent}%` } as CSSProperties;
  return (
    <div className={styles.gauge} data-state={state} aria-busy={busy}>
      <div className={styles.head}>
        <span id={`${id}-label`} className={styles.label}>
          {tPersona('gaugeLabel')}
        </span>
        <span className={styles.value}>{value}</span>
      </div>
      <div
        role="meter"
        className={styles.track}
        style={widths}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-note`}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={now}
        aria-valuetext={text}
      >
        <span className={styles.other} />
        <span className={styles.persona} />
      </div>
      <p id={`${id}-note`} className={styles.note}>
        {children}
      </p>
    </div>
  );
}

/** 量れた結果の内訳と、上限が近い・超えたときの一言 */
function GaugeNote({ gauge, state, other }: { gauge: PromptGauge; state: GaugeState; other: number }) {
  return (
    <>
      <span className={styles.legend} data-part="persona">
        {tPersona('gaugePersona', { count: gaugeNumber(gauge.persona) })}
      </span>
      <span className={styles.legend} data-part="other">
        {tPersona('gaugeOther', { count: gaugeNumber(other) })}
      </span>
      {state !== 'ok' && (
        <span className={styles.alert}>{tPersona(state === 'over' ? 'gaugeOver' : 'gaugeWarning')}</span>
      )}
    </>
  );
}

/** プロンプトの容量ゲージ: いまの設定での指示全体の長さと、そのうち人格と文体が占める分 */
export function PromptGaugeMeter({ draft, agentId }: PromptGaugeMeterProps) {
  const { gauge, pending, failed } = usePromptGauge(draft, agentId);
  if (!gauge) {
    const status = tPersona(failed ? 'gaugeUnavailable' : 'gaugePending');
    return (
      <GaugeFrame
        state="ok"
        busy={pending}
        value={status}
        text={status}
        limit={0}
        now={0}
        otherPercent={0}
        personaPercent={0}
      />
    );
  }
  const view = gaugeView(gauge);
  const numbers = {
    used: gaugeNumber(gauge.used),
    limit: gaugeNumber(gauge.limit),
    persona: gaugeNumber(gauge.persona),
  };
  return (
    <GaugeFrame
      state={view.state}
      busy={pending}
      value={tPersona('gaugeValue', numbers)}
      text={tPersona('gaugeText', numbers)}
      limit={gauge.limit}
      now={Math.min(gauge.used, gauge.limit)}
      otherPercent={view.otherPercent}
      personaPercent={view.personaPercent}
    >
      <GaugeNote gauge={gauge} state={view.state} other={view.other} />
    </GaugeFrame>
  );
}
