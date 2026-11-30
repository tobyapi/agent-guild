// モデルと推論の深さ・利用枠（BackendInfo.models と、backendOptions の EFFORT_OPTION・ACCESS_PROGRAM_OPTION）の判定
// （docs/design.md §2・§5）。
// Rust の保存時検証（guild-domain の backend/options.rs）と同じ判定を、編集画面とモックで使う。
// モデルが空なら既定のモデル（defaultModel）で考える。推論の深さは空 = 選ばない = 既定（キーを保存しない）。
import { ACCESS_PROGRAM_OPTION, EFFORT_OPTION } from '@/shared/types/domain';
import type { BackendInfo, ModelSpec } from '@/shared/types/domain';
import { t } from './i18n';

/** 実際に使うモデル（空なら既定のモデル）の定義。バックエンドかモデルが一覧に無ければ undefined */
export function modelSpecOf(backend: BackendInfo | undefined, model: string): ModelSpec | undefined {
  if (!backend) return undefined;
  const id = model === '' ? backend.defaultModel : model;
  return backend.models.find((spec) => spec.id === id);
}

/** 推論の深さがモデルで選べなければ、その知らせ。モデルが一覧に無ければ確かめない（使えない値はランナーが無視する） */
export function checkEffort(backend: BackendInfo | undefined, model: string, effort: string): string | null {
  const spec = modelSpecOf(backend, model);
  if (effort === '' || !spec || spec.efforts.includes(effort)) return null;
  if (spec.efforts.length === 0) return t('effortUnsupported', { model: spec.label });
  return t('effortInvalid', { model: spec.label, effort });
}

/** backendOptions の推論の深さ（なければ空 = 既定） */
export function effortFrom(options: Readonly<Record<string, unknown>>): string {
  const effort = options[EFFORT_OPTION];
  return typeof effort === 'string' ? effort : '';
}

/** backendOptions に推論の深さを入れる（空なら取り除く） */
export function withEffort(options: Readonly<Record<string, unknown>>, effort: string): Record<string, unknown> {
  const rest = Object.fromEntries(Object.entries(options).filter(([key]) => key !== EFFORT_OPTION));
  return effort === '' ? rest : { ...rest, [EFFORT_OPTION]: effort };
}

/** 標準の利用枠（選ばないときにサーバーが使う枠。選択肢には出さない） */
const STANDARD_PROGRAM = 'standard';

/**
 * モデルが枠を選ばなくても使う枠（standard を受け付けず、枠が1つだけのとき。例: daybreak_blue 専用のモデル）。
 * なければ null（サーバーの既定 = 標準）
 */
export function fixedAccessProgram(spec: ModelSpec): string | null {
  const programs = spec.accessPrograms ?? [];
  return !programs.includes(STANDARD_PROGRAM) && programs.length === 1 ? (programs[0] ?? null) : null;
}

/** 利用枠の選択肢（標準と、選ばなくても使う枠は「既定」に含めるので出さない） */
export function accessProgramChoices(spec: ModelSpec): string[] {
  const fixed = fixedAccessProgram(spec);
  return (spec.accessPrograms ?? []).filter((program) => program !== STANDARD_PROGRAM && program !== fixed);
}

/** 利用枠がモデルで選べなければ、その知らせ。モデルが一覧に無ければ確かめない（使えない値はランナーが無視する） */
export function checkAccessProgram(backend: BackendInfo | undefined, model: string, program: string): string | null {
  const spec = modelSpecOf(backend, model);
  if (program === '' || !spec || (spec.accessPrograms ?? []).includes(program)) return null;
  return t('accessProgramInvalid', { model: spec.label, program });
}

/** backendOptions の利用枠（なければ空 = 既定） */
export function accessProgramFrom(options: Readonly<Record<string, unknown>>): string {
  const program = options[ACCESS_PROGRAM_OPTION];
  return typeof program === 'string' ? program : '';
}

/** backendOptions に利用枠を入れる（空なら取り除く） */
export function withAccessProgram(
  options: Readonly<Record<string, unknown>>,
  program: string,
): Record<string, unknown> {
  const rest = Object.fromEntries(Object.entries(options).filter(([key]) => key !== ACCESS_PROGRAM_OPTION));
  return program === '' ? rest : { ...rest, [ACCESS_PROGRAM_OPTION]: program };
}
