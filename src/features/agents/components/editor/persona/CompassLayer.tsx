import { memo, useId, useMemo } from 'react';
import { useLanguage } from '@/shared/i18n';
import { AXIS_KEYS, PERSONA_AXIS_RANGE } from '@/shared/lib/persona';
import { Button } from '@/shared/ui';
import type { MindAxes } from '@/shared/types/domain';
import { tEditor } from '../../../i18n/editor';
import { tPersona } from '../../../i18n/persona';
import type { DraftUpdate } from '../../../model/draft';
import { axisStepKey, isNeutralAxes, NEUTRAL_AXES, withAxis } from '../../../model/personaEdit';
import type { AxisKey } from '../../../model/personaEdit';
import { personalitiesIn } from '../../../model/personas/personalities';
import { EditorSection } from '../EditorSection';
import { PersonaPresetField } from '../PersonaPresetField';
import type { PersonaEdit } from './usePersonaEdit';
import styles from './CompassLayer.module.css';

interface AxisSliderProps {
  axis: AxisKey;
  value: number;
  onChange: (axis: AxisKey, value: number) => void;
}

/** 思考コンパスの1軸: 両端の言葉を添えた5段階のスライダー。いまの段階を文字でも出し、読み上げにも使う */
function AxisSlider({ axis, value, onChange }: AxisSliderProps) {
  const id = useId();
  const step = tPersona(axisStepKey(axis, value));
  return (
    <div className={styles.axis}>
      <div className={styles.axisHead}>
        <label htmlFor={id} className={styles.axisLabel}>
          {tPersona(`${axis}Label`)}
        </label>
        <span className={styles.step} data-set={value !== 0}>
          {step}
        </span>
      </div>
      <input
        id={id}
        type="range"
        className={styles.slider}
        min={-PERSONA_AXIS_RANGE}
        max={PERSONA_AXIS_RANGE}
        step={1}
        value={value}
        aria-valuetext={step}
        aria-describedby={`${id}-low ${id}-high`}
        onChange={(event) => onChange(axis, Number(event.target.value))}
      />
      <div className={styles.poles}>
        <span id={`${id}-low`}>{tPersona(`${axis}Low`)}</span>
        <span id={`${id}-high`}>{tPersona(`${axis}High`)}</span>
      </div>
    </div>
  );
}

export interface CompassLayerProps {
  personality: string;
  axes: MindAxes;
  update: DraftUpdate;
  edit: PersonaEdit;
}

/** 第2層「思考コンパス」: 判断・伝え方・発想の3軸と、性格（自由入力とプリセット） */
export const CompassLayer = memo(function CompassLayer({ personality, axes, update, edit }: CompassLayerProps) {
  const language = useLanguage();
  const presets = useMemo(() => personalitiesIn(language), [language]);
  const setAxis = (axis: AxisKey, value: number) =>
    edit((persona) => ({ ...persona, axes: withAxis(persona.axes, axis, value) }));
  return (
    <EditorSection title={tPersona('compassLayer')} description={tPersona('compassLayerHint')}>
      <div className={styles.axes}>
        {AXIS_KEYS.map((axis) => (
          <AxisSlider key={axis} axis={axis} value={axes[axis]} onChange={setAxis} />
        ))}
        <Button
          variant="link"
          size="sm"
          className={styles.reset}
          disabled={isNeutralAxes(axes)}
          onClick={() => edit((persona) => ({ ...persona, axes: { ...NEUTRAL_AXES } }))}
        >
          {tPersona('compassReset')}
        </Button>
      </div>
      <PersonaPresetField
        label={tEditor('personalityLabel')}
        value={personality}
        onChange={(value) => update('personality', value)}
        presets={presets}
        placeholder={tEditor('personalityPlaceholder')}
      />
    </EditorSection>
  );
});
