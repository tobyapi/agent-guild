import { migrateStoredVoiceMode, VOICE_MODES } from '@/shared/lib/voice';
import { CheckboxField, FieldError, SelectField } from '@/shared/ui';
import type { VoiceSettings } from '@/shared/types/domain';
import { tVoice } from '../../i18n/voice';
import styles from './VoiceFields.module.css';

export interface VoiceFieldsProps {
  value: VoiceSettings;
  onChange: (value: VoiceSettings) => void;
  error?: string | null;
}

/** 会話の文体: 自動・いつもの口調・指定。指定のときだけ、毎回すべて使う文体を選んだ順に選ぶ */
export function VoiceFields({ value, onChange, error }: VoiceFieldsProps) {
  const selection = migrateStoredVoiceMode(value.mode);
  const chosen = value.styles ?? [];
  const toggle = (id: string, on: boolean) => {
    const rest = chosen.filter((style) => style !== id);
    onChange({ ...value, styles: on ? [...rest, id] : rest });
  };
  return (
    <>
      <SelectField
        label={tVoice('label')}
        hint={tVoice('hint')}
        value={selection}
        error={selection === 'fixed' ? null : error}
        onChange={(mode) => onChange({ ...value, mode })}
      >
        <option value="auto">{tVoice('auto')}</option>
        <option value="off">{tVoice('off')}</option>
        <option value="fixed">{tVoice('fixed')}</option>
      </SelectField>
      {selection !== 'off' && (
        <SelectField
          label={tVoice('intensity')}
          value={value.intensity}
          onChange={(intensity) => onChange({ ...value, intensity: intensity as VoiceSettings['intensity'] })}
        >
          <option value="weak">{tVoice('weak')}</option>
          <option value="medium">{tVoice('medium')}</option>
          <option value="strong">{tVoice('strong')}</option>
        </SelectField>
      )}
      {selection === 'fixed' && (
        <fieldset className={styles.styles}>
          <legend className={styles.legend}>{tVoice('styles')}</legend>
          <p className={styles.hint}>{tVoice('stylesHint')}</p>
          {error && <FieldError message={error} />}
          <div className={styles.list}>
            {VOICE_MODES.map((mode) => {
              const order = chosen.indexOf(mode.id);
              return (
                <CheckboxField
                  key={mode.id}
                  label={order >= 0 ? `${order + 1}. ${mode.title}` : mode.title}
                  hint={mode.usage}
                  checked={order >= 0}
                  onChange={(on) => toggle(mode.id, on)}
                />
              );
            })}
          </div>
        </fieldset>
      )}
    </>
  );
}
