import { useId } from 'react';
import { normalizeVoice, VOICE_GROUPS, VOICE_MODES } from '@/shared/lib/voice';
import type { VoiceSettings } from '@/shared/types/domain';
import { tVoice } from '../../i18n/voice';
import styles from './VoiceFields.module.css';

export interface VoiceFieldsProps {
  value: VoiceSettings;
  onChange: (value: VoiceSettings) => void;
}

export function selectedVoiceTitles(value: VoiceSettings): string[] {
  return value.styles.flatMap((id) => {
    const mode = VOICE_MODES.find((candidate) => candidate.id === id);
    return mode ? [mode.title] : [];
  });
}

export function VoiceFields({ value, onChange }: VoiceFieldsProps) {
  const id = useId();
  const chosen = value.styles;
  const selectedTitles = selectedVoiceTitles(value);
  const structure = VOICE_MODES.find((mode) => mode.group === 'structure' && chosen.includes(mode.id));
  const changeStyle = (remove: string | undefined, add: string | undefined) => {
    const remaining = chosen.filter((item) => item !== remove);
    onChange(normalizeVoice({ styles: add ? [...remaining, add] : remaining }));
  };

  return (
    <div className={styles.content}>
      <p className={styles.hint}>{tVoice('hint')}</p>
      {selectedTitles.length > 0 && (
        <ul className={styles.selected} aria-label={tVoice('selectedLabel')}>
          {selectedTitles.map((title) => (
            <li key={title}>{title}</li>
          ))}
        </ul>
      )}
      {VOICE_GROUPS.map((group) => {
        const single = group === 'structure';
        return (
          <fieldset key={group} className={styles.group} aria-describedby={`${id}-${group}`}>
            <legend className={styles.legend}>{tVoice(group)}</legend>
            <p id={`${id}-${group}`} className={styles.hint}>
              {tVoice(single ? 'structureHint' : 'multiHint')}
            </p>
            <div className={styles.list}>
              {single && (
                <StyleOption
                  type="radio"
                  name={id}
                  title={tVoice('structureNone')}
                  checked={!structure}
                  onChange={() => changeStyle(structure?.id, undefined)}
                />
              )}
              {VOICE_MODES.filter((mode) => mode.group === group).map((mode) => (
                <StyleOption
                  key={mode.id}
                  type={single ? 'radio' : 'checkbox'}
                  name={single ? id : undefined}
                  title={mode.title}
                  usage={mode.usage}
                  checked={chosen.includes(mode.id)}
                  onChange={(checked) =>
                    single
                      ? changeStyle(structure?.id, mode.id)
                      : changeStyle(checked ? undefined : mode.id, checked ? mode.id : undefined)
                  }
                />
              ))}
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}

function StyleOption({
  type,
  name,
  title,
  usage,
  checked,
  onChange,
}: {
  type: 'radio' | 'checkbox';
  name?: string;
  title: string;
  usage?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <label className={styles.option} data-checked={checked}>
      <input
        className={styles.control}
        type={type}
        name={name}
        checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={usage ? `${id}-usage` : undefined}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className={styles.optionTitle} id={`${id}-label`}>
        {title}
      </span>
      {usage && (
        <span className={styles.usage} id={`${id}-usage`}>
          {usage}
        </span>
      )}
    </label>
  );
}
