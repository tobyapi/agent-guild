import { useId } from 'react';
import { Button, Icon } from '@/shared/ui';
import { tEditor } from '../../i18n/editor';
import { groupHeadingAt } from '../../model/personas/presetText';
import type { AnyPreset } from '../../model/personas/types';
import styles from './PresetOptions.module.css';

interface PresetOptionsProps {
  items: readonly AnyPreset[];
  matchedId?: string;
  onApply: (preset: AnyPreset, action: 'replace' | 'append') => void;
}

export function PresetOptions({ items, matchedId, onApply }: PresetOptionsProps) {
  const id = useId();
  const groups: Array<{ label: string; presets: AnyPreset[] }> = [];
  items.forEach((item, index) => {
    const heading = groupHeadingAt(items, index);
    if (heading || index === 0) groups.push({ label: heading ?? tEditor('presetGroupStandard'), presets: [] });
    groups.at(-1)?.presets.push(item);
  });

  return groups.map(({ label, presets }) => (
    <div key={label} className={styles.group}>
      <h5 className={styles.groupLabel}>{label}</h5>
      <ul className={styles.grid}>
        {presets.map((preset) => {
          const applied = matchedId === preset.id;
          return (
            <li key={preset.id}>
              <details name={id} className={styles.card} data-applied={applied}>
                <summary
                  className={styles.summary}
                  aria-labelledby={`${id}-${preset.id}`}
                  aria-describedby={`${id}-${preset.id}-preview`}
                >
                  <span className={styles.title} id={`${id}-${preset.id}`}>
                    {preset.label}
                    {applied && <span className={styles.applied}>{tEditor('presetApplied')}</span>}
                  </span>
                  <Icon name="chevron" className={styles.chevron} />
                  <span id={`${id}-${preset.id}-preview`} className={preset.sample ? styles.sample : styles.excerpt}>
                    {preset.sample ? tEditor('presetSample', { sample: preset.sample }) : preset.text}
                  </span>
                </summary>
                <div className={styles.details}>
                  <p>{preset.text}</p>
                  <div className={styles.actions}>
                    <Button variant="secondary" size="sm" onClick={() => onApply(preset, 'replace')}>
                      {tEditor('presetReplace')}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => onApply(preset, 'append')}>
                      {tEditor('presetAppend')}
                    </Button>
                  </div>
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  ));
}
