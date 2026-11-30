// モデルと推論の深さ・利用枠の選択肢の表示（判定は shared/lib/models.ts）。
import { fixedAccessProgram, modelSpecOf } from '@/shared/lib/models';
import { tBrain } from '../i18n/brain';
import type { BackendInfo, ModelSpec } from '@/shared/types/domain';

/** モデルの「既定」の選択肢の名前 */
export function defaultModelLabel(backend: BackendInfo): string {
  if (backend.defaultModel === '') return tBrain('defaultModelAuto');
  return tBrain('defaultNamed', { value: modelSpecOf(backend, '')?.label ?? backend.defaultModel });
}

/** 推論の深さの「既定」の選択肢の名前 */
export function defaultEffortLabel(spec: ModelSpec): string {
  return spec.defaultEffort === null
    ? tBrain('defaultEffortAuto')
    : tBrain('defaultNamed', { value: spec.defaultEffort });
}

/** 利用枠の表示名（Codex の Cyber のアクセスプログラムの ID → 製品名。知らない枠は ID のまま） */
const ACCESS_PROGRAM_NAMES: Readonly<Record<string, string>> = {
  daybreak_blue: 'Daybreak Blue',
  daybreak_red: 'Daybreak Red',
};

export function accessProgramLabel(program: string): string {
  return ACCESS_PROGRAM_NAMES[program] ?? program;
}

/** 利用枠の「既定」の選択肢の名前（選ばなくても使う枠があればその名前、なければ標準） */
export function defaultAccessProgramLabel(spec: ModelSpec): string {
  const fixed = fixedAccessProgram(spec);
  return fixed === null ? tBrain('defaultAccessProgram') : tBrain('defaultNamed', { value: accessProgramLabel(fixed) });
}
