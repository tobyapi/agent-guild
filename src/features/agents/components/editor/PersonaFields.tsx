import { memo, useId, useState } from 'react';
import { useLanguage } from '@/shared/i18n';
import { TextAreaField, TextField } from '@/shared/ui';
import type { AgentDraft, DraftUpdate } from '../../model/draft';
import { tEditor } from '../../i18n/editor';
import { tVoice } from '../../i18n/voice';
import { personalities } from '../../model/personas/personalities';
import { tones } from '../../model/personas/tones';
import { EditorSection } from './EditorSection';
import { selectedVoiceTitles, VoiceFields } from './VoiceFields';
import { PersonaPresetField, presetSummary } from './PersonaPresetField';
import styles from './PersonaFields.module.css';

export interface PersonaFieldsProps {
  draft: AgentDraft;
  update: DraftUpdate;
}

function tabAfterKey(key: string, index: number, count: number): number | undefined {
  if (key === 'ArrowRight') return (index + 1) % count;
  if (key === 'ArrowLeft') return (index + count - 1) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return undefined;
}

export function PersonaFields({ draft, update }: PersonaFieldsProps) {
  return (
    <EditorSection title={tEditor('personaSection')}>
      <TextField
        label={tEditor('roleLabel')}
        optional
        value={draft.role}
        onChange={(value) => update('role', value)}
        placeholder={tEditor('rolePlaceholder')}
      />
      <TextAreaField
        label={tEditor('expertiseLabel')}
        optional
        value={draft.expertise}
        onChange={(value) => update('expertise', value)}
        hint={tEditor('expertiseHint')}
        placeholder={tEditor('expertisePlaceholder')}
        rows={2}
      />
      <PersonaPreferences personality={draft.personality} tone={draft.tone} voice={draft.voice} update={update} />
    </EditorSection>
  );
}

function voiceSummary(voice: AgentDraft['voice']) {
  const [firstVoice, ...otherVoices] = selectedVoiceTitles(voice);
  return otherVoices.length && firstVoice
    ? tVoice('selectedMore', { first: firstVoice, count: otherVoices.length })
    : (firstVoice ?? tEditor('personaUnset'));
}

type PreferencesProps = Pick<AgentDraft, 'personality' | 'tone' | 'voice'> & { update: DraftUpdate };

// 別の欄を編集しても、開いた候補や検索を保ったまま一覧の再描画を省く。
const PersonaPreferences = memo(function PersonaPreferences({ update, ...draft }: PreferencesProps) {
  useLanguage();
  const id = useId();
  const [active, setActive] = useState(0);
  const personalityPresets = personalities();
  const tonePresets = tones();
  const tabs = [
    [tEditor('personalityLabel'), presetSummary(personalityPresets, draft.personality)],
    [tEditor('toneLabel'), presetSummary(tonePresets, draft.tone)],
    [tVoice('label'), voiceSummary(draft.voice)],
  ];
  const panels = [
    <PersonaPresetField
      label={tEditor('personalityLabel')}
      value={draft.personality}
      onChange={(value) => update('personality', value)}
      presets={personalityPresets}
      placeholder={tEditor('personalityPlaceholder')}
    />,
    <PersonaPresetField
      label={tEditor('toneLabel')}
      value={draft.tone}
      onChange={(value) => update('tone', value)}
      presets={tonePresets}
      placeholder={tEditor('tonePlaceholder')}
    />,
    <VoiceFields value={draft.voice} onChange={(voice) => update('voice', voice)} />,
  ];
  return (
    <div className={styles.workspace}>
      <div role="tablist" aria-label={tEditor('personaPreferences')} className={styles.tabs}>
        {tabs.map(([label, summary], index) => (
          <button
            key={index}
            type="button"
            role="tab"
            id={`${id}-tab-${index}`}
            aria-labelledby={`${id}-label-${index}`}
            aria-describedby={`${id}-summary-${index}`}
            aria-controls={`${id}-panel-${index}`}
            aria-selected={active === index}
            tabIndex={active === index ? 0 : -1}
            className={styles.tab}
            onClick={() => setActive(index)}
            onKeyDown={(event) => {
              const next = tabAfterKey(event.key, index, tabs.length);
              if (next === undefined) return;
              event.preventDefault();
              setActive(next);
              document.getElementById(`${id}-tab-${next}`)?.focus();
            }}
          >
            <span id={`${id}-label-${index}`} className={styles.tabLabel}>
              {label}
            </span>
            <span id={`${id}-summary-${index}`} className={styles.tabSummary}>
              {summary}
            </span>
          </button>
        ))}
      </div>
      {panels.map((panel, index) => (
        <div
          key={index}
          id={`${id}-panel-${index}`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${index}`}
          hidden={active !== index}
          className={styles.panel}
        >
          {panel}
        </div>
      ))}
    </div>
  );
});
