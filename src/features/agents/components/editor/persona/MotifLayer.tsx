import { memo } from 'react';
import { MotifField } from '@/features/sounds';
import { useLanguage } from '@/shared/i18n';
import type { Motif } from '@/shared/types/domain';
import { tPersona } from '../../../i18n/persona';
import { EditorSection } from '../EditorSection';
import type { PersonaEdit } from './usePersonaEdit';

export interface MotifLayerProps {
  motif: Motif | null;
  /** おまかせの音色を決める元（エージェントの ID）。保存前は null（おまかせの音色は保存したときに決まる） */
  seed: string | null;
  edit: PersonaEdit;
}

/** 固有の音色（発言が届いたときに鳴るモチーフ）。部品と説明は sounds feature が持つ */
export const MotifLayer = memo(function MotifLayer({ motif, seed, edit }: MotifLayerProps) {
  useLanguage();
  return (
    <EditorSection title={tPersona('motifLayer')}>
      <MotifField value={motif} onChange={(next) => edit((persona) => ({ ...persona, motif: next }))} seed={seed} />
    </EditorSection>
  );
});
