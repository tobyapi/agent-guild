import { memo } from 'react';
import { useLanguage } from '@/shared/i18n';
import { instructionsExcess, PERSONA_INSTRUCTIONS_MAX } from '@/shared/lib/persona';
import { TextAreaField } from '@/shared/ui';
import { tPersona } from '../../../i18n/persona';
import { instructionsLength } from '../../../model/personaEdit';
import { gaugeNumber } from '../../../model/promptGauge';
import styles from './InstructionsField.module.css';

export interface InstructionsFieldProps {
  value: string;
  /** 上限を超えているときの文面（入力欄を離れるか、超えたときから出す） */
  error?: string;
  onChange: (value: string) => void;
  onBlur: () => void;
}

/** 第1層の「個別の仕事ルール」: 入力欄と、上限に対する文字数 */
export const InstructionsField = memo(function InstructionsField({
  value,
  error,
  onChange,
  onBlur,
}: InstructionsFieldProps) {
  useLanguage();
  const excess = instructionsExcess(value);
  const count = (
    <span className={styles.count} data-over={excess > 0}>
      {tPersona('instructionsCount', {
        count: gaugeNumber(instructionsLength(value)),
        max: gaugeNumber(PERSONA_INSTRUCTIONS_MAX),
      })}
      {excess > 0 && (
        <span className={styles.over}>{tPersona('instructionsOver', { excess: gaugeNumber(excess) })}</span>
      )}
    </span>
  );
  return (
    <TextAreaField
      label={tPersona('instructionsLabel')}
      optional
      labelAction={count}
      value={value}
      onChange={onChange}
      onBlur={onBlur}
      error={error}
      hint={tPersona('instructionsHint')}
      placeholder={tPersona('instructionsPlaceholder')}
      rows={4}
    />
  );
});
