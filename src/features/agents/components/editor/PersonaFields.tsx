import { memo, useCallback } from 'react';
import { useLanguage } from '@/shared/i18n';
import { TextAreaField, TextField } from '@/shared/ui';
import type { AgentDraft, DraftUpdate } from '../../model/draft';
import type { AgentField } from '../../model/validation';
import { tEditor } from '../../i18n/editor';
import { tPersona } from '../../i18n/persona';
import { EditorSection } from './EditorSection';
import { CompassLayer } from './persona/CompassLayer';
import { InstructionsField } from './persona/InstructionsField';
import { MotifLayer } from './persona/MotifLayer';
import { PromptGaugeMeter } from './persona/PromptGaugeMeter';
import { SceneLayer } from './persona/SceneLayer';
import { usePersonaEdit } from './persona/usePersonaEdit';
import { VoiceLayer } from './persona/VoiceLayer';

export interface PersonaFieldsProps {
  draft: AgentDraft;
  update: DraftUpdate;
  /** 編集中のエージェント（新規作成中は null） */
  agentId?: string | null;
  /** 人格の検証エラー（個別の仕事ルールの欄に出す。保存で返ったものも含む） */
  error?: string;
  /** 入力欄を離れた（初回の検証エラーはそこから出す） */
  touch?: (field: AgentField) => void;
}

type RoleTextsProps = Pick<AgentDraft, 'role' | 'expertise'> & { update: DraftUpdate };

/** 担当と得意分野（ほかの欄の打鍵では描き直さない） */
const RoleTexts = memo(function RoleTexts({ role, expertise, update }: RoleTextsProps) {
  useLanguage();
  return (
    <>
      <TextField
        label={tEditor('roleLabel')}
        optional
        value={role}
        onChange={(value) => update('role', value)}
        placeholder={tEditor('rolePlaceholder')}
      />
      <TextAreaField
        label={tEditor('expertiseLabel')}
        optional
        value={expertise}
        onChange={(value) => update('expertise', value)}
        hint={tEditor('expertiseHint')}
        placeholder={tEditor('expertisePlaceholder')}
        rows={2}
      />
    </>
  );
});

/**
 * 人格タブ（4層ペルソナ）: 職能と個別ルール・思考コンパス・声と文体・場面の使い分けと、固有の音色。
 * 層ごとに memo で区切り、人格の変更は update('persona', 次の人格) で保存の流れに乗せる
 */
export function PersonaFields({ draft, update, agentId = null, error, touch }: PersonaFieldsProps) {
  useLanguage();
  const { persona } = draft;
  const edit = usePersonaEdit(persona, update);
  const onInstructions = useCallback(
    (instructions: string) => edit((current) => ({ ...current, instructions })),
    [edit],
  );
  const onInstructionsBlur = useCallback(() => touch?.('persona'), [touch]);
  return (
    <>
      <EditorSection title={tPersona('roleLayer')} description={tPersona('roleLayerHint')}>
        <RoleTexts role={draft.role} expertise={draft.expertise} update={update} />
        <InstructionsField
          value={persona.instructions}
          error={error}
          onChange={onInstructions}
          onBlur={onInstructionsBlur}
        />
        <PromptGaugeMeter draft={draft} agentId={agentId} />
      </EditorSection>
      <CompassLayer personality={draft.personality} axes={persona.axes} update={update} edit={edit} />
      <VoiceLayer
        tone={draft.tone}
        voice={draft.voice}
        address={persona.address}
        intensity={persona.intensity}
        update={update}
        edit={edit}
      />
      <SceneLayer modulation={persona.modulation} edit={edit} />
      <MotifLayer motif={persona.motif} seed={agentId ?? null} edit={edit} />
    </>
  );
}
