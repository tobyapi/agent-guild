// エージェントの入力の検証と正規化（docs/design.md §2 入力規則をモック用に）。
import { normalizeVoice } from '@/shared/lib/voice';
import { AUTONOMY_INTERVAL_MIN } from '@/shared/lib/limits';
import {
  accessProgramFrom,
  checkAccessProgram,
  checkEffort,
  effortFrom,
  withAccessProgram,
  withEffort,
} from '@/shared/lib/models';
import { checkMemberName } from '@/shared/lib/names';
import { normalizePersona, PERSONA_INSTRUCTIONS_MAX } from '@/shared/lib/persona';
import { rolePermissions, WINDOWS_BASH_OPTION } from '@/shared/lib/permissionPolicy';
import { checkTags, cleanTags } from '@/shared/lib/tags';
import type { AgentInput, BackendInfo, OptionSpec, Permissions } from '@/shared/types/domain';
import { activeAgents, fail } from '../runtime';
import type { MockCore } from '../runtime';
import { checkFrameId } from './frames';

function matchesType(spec: OptionSpec, value: unknown): boolean {
  if (spec.type === 'select') return typeof value === 'string' && spec.choices.includes(value);
  return typeof value === spec.type;
}

/**
 * backendOptions は選んだバックエンドの OptionSpec に合う値だけを残す（未知のキーは捨てる）。
 * 推論の深さと利用枠はモデルで選べるものだけ（選べなければ validation）
 */
function pickOptions(backend: BackendInfo, input: AgentInput): Record<string, unknown> {
  const effort = effortFrom(input.backendOptions);
  const effortProblem = checkEffort(backend, input.model.trim(), effort);
  if (effortProblem !== null) fail('validation', effortProblem, 'backendOptions');
  const program = accessProgramFrom(input.backendOptions);
  const programProblem = checkAccessProgram(backend, input.model.trim(), program);
  if (programProblem !== null) fail('validation', programProblem, 'backendOptions');
  const picked = Object.fromEntries(
    Object.entries(input.backendOptions).filter(([key, value]) =>
      backend.options.some((spec) => spec.key === key && matchesType(spec, value)),
    ),
  );
  return withAccessProgram(withEffort(picked, effort), program);
}

/** 人格を範囲に収める。仕事ルールが長すぎれば受け付けない */
function checkedPersona(input: AgentInput): AgentInput['persona'] {
  return (
    normalizePersona(input.persona) ??
    fail('validation', `個別の仕事ルールは${PERSONA_INSTRUCTIONS_MAX}文字以内にしてください`, 'persona')
  );
}

/** 保存する権限: 届いた値、なければ保存済みの値、作成なら役割の既定 */
function permissionsOf(core: MockCore, input: AgentInput, selfId: string | null): Permissions {
  return (
    input.permissions ??
    core.state.agents.find((agent) => agent.id === selfId)?.permissions ??
    rolePermissions(core.state.templates, input.tags)
  );
}

/** 問題があれば validation で失敗させ、保存してよい形にそろえた入力を返す */
export function validateAgentInput(
  core: MockCore,
  input: AgentInput,
  selfId: string | null,
): AgentInput & { permissions: Permissions } {
  const taken = activeAgents(core)
    .filter((agent) => agent.id !== selfId)
    .map((agent) => agent.name);
  const nameProblem = checkMemberName(input.name, [...taken, core.state.me.name]);
  if (nameProblem !== null) fail('validation', nameProblem, 'name');
  const tagProblem = checkTags(input.tags);
  if (tagProblem !== null) fail('validation', tagProblem, 'tags');
  const backend =
    core.state.backends.find((candidate) => candidate.id === input.backend) ??
    fail('validation', `バックエンド「${input.backend}」は使えません`, 'backend');
  if (input.autonomyIntervalMin < AUTONOMY_INTERVAL_MIN) {
    fail('validation', `自発活動の間隔は${AUTONOMY_INTERVAL_MIN}分以上にしてください`, 'autonomyIntervalMin');
  }
  if (
    input.backend === 'ollama' &&
    input.backendOptions.enableTools === true &&
    backend.models.find((model) => model.id === (input.model || backend.defaultModel))?.tools !== true
  )
    fail('validation', '道具に対応したモデルを選んでください', 'permissions');
  const permissions = permissionsOf(core, input, selfId);
  const backendOptions = pickOptions(backend, input);
  // 隔離なし Bash の同意は「コマンドを実行」を許している間だけ持つ（Rust の Agent::new と同じ）
  if (!permissions.runCommands) delete backendOptions[WINDOWS_BASH_OPTION];
  return {
    ...input,
    persona: checkedPersona(input),
    voice: normalizeVoice(input.voice),
    name: input.name.trim(),
    frame: checkFrameId(input.frame),
    tags: cleanTags(input.tags),
    permissions,
    backendOptions,
  };
}
