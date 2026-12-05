import { normalizeVoice, VOICE_GROUPS, VOICE_MODES } from '@/shared/lib/voice';
import { CheckboxField } from '@/shared/ui';
import type { VoiceSettings } from '@/shared/types/domain';
import { tVoice } from '../../i18n/voice';
import styles from './VoiceFields.module.css';

export interface VoiceFieldsProps {
  value: VoiceSettings;
  onChange: (value: VoiceSettings) => void;
}

export function VoiceFields({ value, onChange }: VoiceFieldsProps) {
  const chosen = value.styles;
  const structure = VOICE_MODES.find((mode) => mode.group === 'structure' && chosen.includes(mode.id));

  return (
    <fieldset className={styles.styles}>
      <legend className={styles.legend}>{tVoice('label')}</legend>
      <p className={styles.hint}>{tVoice('hint')}</p>
      {VOICE_GROUPS.map((group) => (
        <fieldset key={group} className={styles.styles}>
          <legend className={styles.legend}>{tVoice(group)}</legend>
          {group === 'structure' && <p className={styles.hint}>{tVoice('structureHint')}</p>}
          <div className={styles.list}>
            {VOICE_MODES.filter((mode) => mode.group === group).map((mode) => {
              const checked = chosen.includes(mode.id);
              const toggle = (on: boolean) => {
                const replaced = group === 'structure' && on ? structure?.id : mode.id;
                const rest = chosen.filter((id) => id !== replaced);
                onChange(normalizeVoice({ styles: on ? [...rest, mode.id] : rest }));
              };
              return (
                <CheckboxField key={mode.id} label={mode.title} hint={mode.usage} checked={checked} onChange={toggle} />
              );
            })}
          </div>
        </fieldset>
      ))}
    </fieldset>
  );
}
