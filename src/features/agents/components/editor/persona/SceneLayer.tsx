import { memo } from 'react';
import { useLanguage } from '@/shared/i18n';
import { RadioGroup } from '@/shared/ui';
import type { RadioOption } from '@/shared/ui';
import type { Modulation } from '@/shared/types/domain';
import { tPersona } from '../../../i18n/persona';
import { EditorSection } from '../EditorSection';
import type { PersonaEdit } from './usePersonaEdit';

function modulationOptions(): ReadonlyArray<RadioOption<Modulation>> {
  return [
    { value: 'smart', label: tPersona('modulationSmart'), description: tPersona('modulationSmartHint') },
    { value: 'always', label: tPersona('modulationAlways'), description: tPersona('modulationAlwaysHint') },
  ];
}

/** 第4層「場面の使い分け」: 実務では明快に・挨拶や雑談では豊かに（Smart Work Mode）か、いつも同じ濃さか */
export const SceneLayer = memo(function SceneLayer({
  modulation,
  edit,
}: {
  modulation: Modulation;
  edit: PersonaEdit;
}) {
  useLanguage();
  return (
    <EditorSection title={tPersona('sceneLayer')}>
      <RadioGroup
        legend={tPersona('modulationLegend')}
        value={modulation}
        options={modulationOptions()}
        columns={2}
        onChange={(next) => edit((persona) => ({ ...persona, modulation: next }))}
      />
    </EditorSection>
  );
});
