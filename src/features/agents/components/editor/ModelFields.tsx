import { SelectField, TextField } from '@/shared/ui';
import type { BackendInfo, ModelSpec } from '@/shared/types/domain';
import { accessProgramChoices, fixedAccessProgram, modelSpecOf } from '@/shared/lib/models';
import { tBrain } from '../../i18n/brain';
import {
  accessProgramLabel,
  defaultAccessProgramLabel,
  defaultEffortLabel,
  defaultModelLabel,
} from '../../model/models';

export interface ModelFieldsProps {
  backend: BackendInfo | undefined;
  model: string;
  effort: string;
  effortError?: string;
  /** 利用枠（空なら既定。選んだモデルが枠を申告するときだけ出す） */
  accessProgram: string;
  accessProgramError?: string;
  onModel: (model: string) => void;
  onEffort: (effort: string) => void;
  onAccessProgram: (program: string) => void;
}

/**
 * モデルと推論の深さ。バックエンドがモデルの一覧を申告していれば選択式で、推論の深さは選んだモデルが選べるものだけ。
 * 利用枠（Codex の Daybreak Blue など）は、選んだモデルが標準以外の枠を申告するときだけ出す。
 * 一覧が分からなければモデルは自由入力（推論の深さと利用枠は選べない）
 */
export function ModelFields({
  backend,
  model,
  effort,
  effortError,
  accessProgram,
  accessProgramError,
  onModel,
  onEffort,
  onAccessProgram,
}: ModelFieldsProps) {
  if (!backend || backend.models.length === 0) {
    return (
      <TextField
        label={tBrain('modelLabel')}
        optional
        value={model}
        onChange={onModel}
        placeholder={
          backend?.defaultModel
            ? tBrain('defaultValue', { value: backend.defaultModel })
            : tBrain('modelDefaultPlaceholder')
        }
        hint={tBrain('modelHint')}
        spellCheck={false}
      />
    );
  }
  const spec = modelSpecOf(backend, model);
  const listed = model === '' || spec !== undefined;
  return (
    <>
      <SelectField
        label={tBrain('modelLabel')}
        value={model}
        onChange={onModel}
        hint={spec && spec.description !== '' ? spec.description : undefined}
      >
        <option value="">{defaultModelLabel(backend)}</option>
        {backend.models.map((candidate) => (
          <option key={candidate.id} value={candidate.id}>
            {candidate.label}
          </option>
        ))}
        {!listed && <option value={model}>{tBrain('modelUnlisted', { model })}</option>}
      </SelectField>
      {spec && <EffortField spec={spec} effort={effort} error={effortError} onChange={onEffort} />}
      {spec && (
        <AccessProgramField spec={spec} program={accessProgram} error={accessProgramError} onChange={onAccessProgram} />
      )}
    </>
  );
}

interface EffortFieldProps {
  spec: ModelSpec;
  effort: string;
  error?: string;
  onChange: (effort: string) => void;
}

/** 推論の深さ（選べる深さがなく、選んだ値もなければ出さない） */
function EffortField({ spec, effort, error, onChange }: EffortFieldProps) {
  if (spec.efforts.length === 0 && effort === '') return null;
  const listed = effort === '' || spec.efforts.includes(effort);
  return (
    <SelectField
      label={tBrain('effortLabel')}
      value={effort}
      onChange={onChange}
      error={error}
      hint={tBrain('effortHint')}
    >
      <option value="">{defaultEffortLabel(spec)}</option>
      {spec.efforts.map((choice) => (
        <option key={choice} value={choice}>
          {choice}
        </option>
      ))}
      {!listed && <option value={effort}>{tBrain('effortUnavailable', { effort })}</option>}
    </SelectField>
  );
}

/** 標準以外の枠を選べる（か、選ばなくても標準以外の枠で動く）モデル */
const hasAccessPrograms = (spec: ModelSpec): boolean =>
  accessProgramChoices(spec).length > 0 || fixedAccessProgram(spec) !== null;

interface AccessProgramFieldProps {
  spec: ModelSpec;
  program: string;
  error?: string;
  onChange: (program: string) => void;
}

/** 利用枠（標準以外の枠を申告しないモデルで、選んだ値もなければ出さない） */
function AccessProgramField({ spec, program, error, onChange }: AccessProgramFieldProps) {
  if (!hasAccessPrograms(spec) && program === '') return null;
  // 保存されている枠が選択肢に無くても、モデルが受け付ける枠（standard・固定の枠）ならそのまま示す
  const offered = accessProgramChoices(spec);
  const accepted = (spec.accessPrograms ?? []).includes(program);
  const choices = program === '' || offered.includes(program) || !accepted ? offered : [...offered, program];
  const listed = program === '' || choices.includes(program);
  return (
    <SelectField
      label={tBrain('accessProgramLabel')}
      value={program}
      onChange={onChange}
      error={error}
      hint={tBrain('accessProgramHint')}
    >
      <option value="">{defaultAccessProgramLabel(spec)}</option>
      {choices.map((choice) => (
        <option key={choice} value={choice}>
          {accessProgramLabel(choice)}
        </option>
      ))}
      {!listed && (
        <option value={program}>{tBrain('accessProgramUnavailable', { program: accessProgramLabel(program) })}</option>
      )}
    </SelectField>
  );
}
