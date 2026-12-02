// エージェントの入力の検証と正規化（docs/design.md §2 入力規則をモック用に）。
import { DEFAULT_VOICE, normalizeVoice, voiceProblem } from '@/shared/lib/voice';
import type { VoiceProblem } from '@/shared/lib/voice';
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
import { rolePermissions } from '@/shared/lib/permissionPolicy';
import { checkTags, cleanTags } from '@/shared/lib/tags';
import type { AgentInput, BackendInfo, OptionSpec } from '@/shared/types/domain';
import { activeAgents, fail } from '../runtime';
import type { MockCore } from '../runtime';
import { checkFrameId } from './frames';

/** Rust の normalize_voice の文面（日本語） */
const VOICE_PROBLEMS: Record<VoiceProblem, string> = {
  invalid: '文体は自動・いつもの口調・指定のどれかを選んでください',
  noStyles: '指定する文体を1つ以上選んでください',
  unknownStyle: '一覧にない文体が指定されています',
};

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

/** 問題があれば validation で失敗させ、保存してよい形にそろえた入力を返す */
export function validateAgentInput(
  core: MockCore,
  input: AgentInput,
  selfId: string | null,
): AgentInput & { permissions: ReturnType<typeof rolePermissions> } {
  const taken = activeAgents(core)
    .filter((agent) => agent.id !== selfId)
    .map((agent) => agent.name);
  const voice = input.voice ?? DEFAULT_VOICE;
  const voiceIssue = voiceProblem(voice);
  if (voiceIssue !== null) fail('validation', VOICE_PROBLEMS[voiceIssue], 'voice');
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
  return {
    ...input,
    voice: normalizeVoice(voice),
    name: input.name.trim(),
    frame: checkFrameId(input.frame),
    tags: cleanTags(input.tags),
    permissions: rolePermissions(core.state.templates, input.tags),
    backendOptions: pickOptions(backend, input),
  };
}
