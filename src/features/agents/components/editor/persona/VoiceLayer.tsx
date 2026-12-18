import { memo, useCallback, useId, useMemo } from 'react';
import { useLanguage } from '@/shared/i18n';
import { voiceModesIn } from '@/shared/lib/voice';
import type { VoiceMode } from '@/shared/lib/voice';
import { Segment } from '@/shared/ui';
import type { AddressSlots, VoiceIntensity, VoiceSettings } from '@/shared/types/domain';
import { tEditor } from '../../../i18n/editor';
import { tPersona } from '../../../i18n/persona';
import type { PersonaTextKey } from '../../../i18n/persona';
import { tVoice } from '../../../i18n/voice';
import type { DraftUpdate } from '../../../model/draft';
import { withAddress } from '../../../model/personaEdit';
import type { AddressKey } from '../../../model/personaEdit';
import { tonesIn } from '../../../model/personas/tones';
import { selectedVoiceTitles } from '../../../model/voiceCatalog';
import { EditorSection } from '../EditorSection';
import { PersonaPresetField, presetSummary } from '../PersonaPresetField';
import { VoiceFields } from '../VoiceFields';
import { AddressFields, addressSummary } from './AddressFields';
import { PersonaTabs } from './PersonaTabs';
import type { PersonaEdit } from './usePersonaEdit';
import styles from './VoiceLayer.module.css';

const INTENSITIES = [
  { value: 'faint', label: 'intensityFaint', hint: 'intensityFaintHint' },
  { value: 'standard', label: 'intensityStandard', hint: 'intensityStandardHint' },
  { value: 'rich', label: 'intensityRich', hint: 'intensityRichHint' },
] as const satisfies ReadonlyArray<{ value: VoiceIntensity; label: PersonaTextKey; hint: PersonaTextKey }>;

/** 個性の濃さ（ほのか・標準・濃いめ）と、選んでいる濃さの説明 */
function IntensityField({ value, onChange }: { value: VoiceIntensity; onChange: (value: VoiceIntensity) => void }) {
  const id = useId();
  const current = INTENSITIES.find((level) => level.value === value) ?? INTENSITIES[1];
  return (
    <div className={styles.intensity}>
      <span className={styles.label}>{tPersona('intensityLabel')}</span>
      <Segment
        label={tPersona('intensityLabel')}
        value={value}
        options={INTENSITIES.map((level) => ({ value: level.value, label: tPersona(level.label) }))}
        onChange={onChange}
        describedBy={id}
      />
      <p id={id} className={styles.hint}>
        {tPersona(current.hint)}
      </p>
    </div>
  );
}

function voiceSummary(voice: VoiceSettings, modes: readonly VoiceMode[]): string {
  const [first, ...others] = selectedVoiceTitles(voice, modes);
  if (!first) return tEditor('personaUnset');
  return others.length > 0 ? tVoice('selectedMore', { first, count: others.length }) : first;
}

export interface VoiceLayerProps {
  tone: string;
  voice: VoiceSettings;
  address: AddressSlots;
  intensity: VoiceIntensity;
  update: DraftUpdate;
  edit: PersonaEdit;
}

/**
 * 第3層「声と文体」: 口調・呼び方・会話の文体をタブで切り替えて組み合わせ、最後に個性の濃さを決める。
 * 文体の一覧（VoiceFields）は値と関数が変わらないかぎり描き直さない（呼称の打鍵で18枚を描き直さない）
 */
export const VoiceLayer = memo(function VoiceLayer({ tone, voice, address, intensity, update, edit }: VoiceLayerProps) {
  const language = useLanguage();
  const tonePresets = useMemo(() => tonesIn(language), [language]);
  const onTone = useCallback((value: string) => update('tone', value), [update]);
  const onVoice = useCallback((value: VoiceSettings) => update('voice', value), [update]);
  const onAddress = useCallback(
    (key: AddressKey, value: string) =>
      edit((persona) => ({ ...persona, address: withAddress(persona.address, key, value) })),
    [edit],
  );
  const tabs = [
    {
      label: tEditor('toneLabel'),
      summary: presetSummary(tonePresets, tone),
      panel: (
        <PersonaPresetField
          label={tEditor('toneLabel')}
          value={tone}
          onChange={onTone}
          presets={tonePresets}
          placeholder={tEditor('tonePlaceholder')}
        />
      ),
    },
    {
      label: tPersona('addressTab'),
      summary: addressSummary(address) ?? tEditor('personaUnset'),
      panel: <AddressFields address={address} onChange={onAddress} />,
    },
    {
      label: tVoice('label'),
      summary: voiceSummary(voice, voiceModesIn(language)),
      panel: <VoiceFields value={voice} onChange={onVoice} />,
    },
  ];
  return (
    <EditorSection title={tPersona('voiceLayer')} description={tPersona('voiceLayerHint')}>
      <PersonaTabs label={tPersona('voiceTabs')} tabs={tabs} />
      <IntensityField value={intensity} onChange={(next) => edit((persona) => ({ ...persona, intensity: next }))} />
    </EditorSection>
  );
});
