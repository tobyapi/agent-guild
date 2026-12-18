import { useId } from 'react';
import { Segment } from '@/shared/ui';
import type { SegmentOption } from '@/shared/ui';
import styles from './CardForm.module.css';

export interface ChoiceRowProps<T extends string> {
  label: string;
  value: T;
  options: ReadonlyArray<SegmentOption<T>>;
  /** 選んでいるものの説明 */
  hint: string;
  onChange: (value: T) => void;
}

/** ラベルと説明のついたセグメント（短い択一。矢印キーで選べる） */
export function ChoiceRow<T extends string>({ label, value, options, hint, onChange }: ChoiceRowProps<T>) {
  const hintId = useId();
  return (
    <div className={styles.choice}>
      <span className={styles.label} aria-hidden="true">
        {label}
      </span>
      <Segment label={label} value={value} options={options} onChange={onChange} describedBy={hintId} />
      <p id={hintId} className={styles.hint}>
        {hint}
      </p>
    </div>
  );
}
