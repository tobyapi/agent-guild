import { useId, useState } from 'react';
import { Button, Icon, notifyInfo, RadioGroup, reportError, SelectField, SwitchField, TextField } from '@/shared/ui';
import type { RadioOption } from '@/shared/ui';
import type { Agent, AutonomyMode, Channel } from '@/shared/types/domain';
import { AUTONOMY_INTERVAL_MIN } from '@/shared/lib/limits';
import { tBrain } from '../../i18n/brain';
import {
  autonomyChannelChoices,
  CONSOLIDATE_AUTO_MIN,
  CONSOLIDATE_RUN_MIN,
  parseIntervalMin,
} from '../../model/autonomy';
import { runAutonomous } from '../../store';
import { EditorSection } from './EditorSection';
import type { SectionProps } from './EditorSection';
import styles from './Editor.module.css';

export interface AutonomyFieldsProps extends SectionProps {
  /** 保存済みのエージェント（新規作成中は null） */
  agent: Agent | null;
  channels: ReadonlyArray<Pick<Channel, 'id' | 'name' | 'memberIds'>>;
}

/** 動いたときにすること: 会話を見て動く／記憶の棚卸し（正は Rust の autonomy.rs） */
function modeOptions(): ReadonlyArray<RadioOption<AutonomyMode>> {
  return [
    { value: 'activity', label: tBrain('autonomyModeActivity'), description: tBrain('autonomyModeActivityHint') },
    {
      value: 'consolidate',
      label: tBrain('autonomyModeConsolidate'),
      description: tBrain('autonomyModeConsolidateHint', { min: CONSOLIDATE_AUTO_MIN }),
    },
  ];
}

/** 自発活動: 有効化・動いたときにすること・間隔・投稿先・今すぐ動いてもらう */
export function AutonomyFields({ agent, channels, draft, update, errors, touch }: AutonomyFieldsProps) {
  const choices = autonomyChannelChoices(channels, agent?.id ?? null);
  const minutes = parseIntervalMin(draft.autonomyIntervalMin) ?? AUTONOMY_INTERVAL_MIN;
  const consolidate = draft.autonomyMode === 'consolidate';
  return (
    <EditorSection title={tBrain('autonomySection')}>
      <SwitchField
        label={tBrain('autonomyLabel')}
        hint={tBrain(consolidate ? 'autonomyHintConsolidate' : 'autonomyHint', { minutes })}
        checked={draft.autonomyEnabled}
        onChange={(on) => update('autonomyEnabled', on)}
      />
      <RadioGroup
        legend={tBrain('autonomyModeLegend')}
        value={draft.autonomyMode}
        options={modeOptions()}
        columns={2}
        onChange={(mode) => update('autonomyMode', mode)}
      />
      <div className={styles.row}>
        <TextField
          label={tBrain('intervalLabel')}
          value={draft.autonomyIntervalMin}
          onChange={(value) => update('autonomyIntervalMin', value)}
          onBlur={() => touch('autonomyIntervalMin')}
          error={errors.autonomyIntervalMin}
          type="number"
          min={AUTONOMY_INTERVAL_MIN}
          numeric
        />
        <SelectField
          label={tBrain('postToLabel')}
          value={draft.autonomyChannelId ?? ''}
          onChange={(value) => update('autonomyChannelId', value === '' ? null : value)}
          hint={choices.length === 0 ? tBrain('postToHint') : undefined}
        >
          <option value="">{tBrain('firstChannel')}</option>
          {choices.map((choice) => (
            <option key={choice.id} value={choice.id}>
              #{choice.name}
            </option>
          ))}
        </SelectField>
      </div>
      {agent && <RunNowButton agent={agent} mode={draft.autonomyMode} />}
    </EditorSection>
  );
}

/** 「今すぐ動いてもらう」の添え書き。保存してある動き方で動くので、変えたまま保存していなければその旨を出す */
function runNowHint(agent: Agent, mode: AutonomyMode): string | null {
  if (agent.autonomyMode !== mode) return tBrain('runNowSavedHint');
  return mode === 'consolidate' ? tBrain('runNowConsolidateHint', { min: CONSOLIDATE_RUN_MIN }) : null;
}

function RunNowButton({ agent, mode }: { agent: Agent; mode: AutonomyMode }) {
  const hintId = useId();
  const [busy, setBusy] = useState(false);
  const hint = runNowHint(agent, mode);
  const run = () => {
    setBusy(true);
    void runAutonomous(agent.id)
      .then(() => notifyInfo(tBrain('runStarted', { name: agent.name })), reportError)
      .finally(() => setBusy(false));
  };
  return (
    <div className={styles.runNow}>
      <Button
        size="sm"
        className={styles.inlineAction}
        onClick={run}
        disabled={busy}
        aria-describedby={hint ? hintId : undefined}
      >
        <Icon name="play" />
        {tBrain('runNow')}
      </Button>
      {hint && (
        <p id={hintId} className={styles.help}>
          {hint}
        </p>
      )}
    </div>
  );
}
