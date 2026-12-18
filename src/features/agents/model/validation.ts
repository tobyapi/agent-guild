// エージェントの入力の検証と AgentInput への変換（docs/design.md §2 入力規則。正はサーバの validation）。
import { normalizePersona } from '@/shared/lib/persona';
import { normalizeVoice } from '@/shared/lib/voice';
import { checkAvatar } from '@/shared/lib/avatar';
import { isHexColor } from '@/shared/lib/colors';
import { checkAccessProgram, checkEffort, withAccessProgram, withEffort } from '@/shared/lib/models';
import { checkMemberName } from '@/shared/lib/names';
import { checkTags, cleanTags } from '@/shared/lib/tags';
import type { AgentInput, BackendInfo, ErrorCode } from '@/shared/types/domain';
import { tBrain } from '../i18n/brain';
import { checkIntervalMin, DEFAULT_INTERVAL_MIN, parseIntervalMin } from './autonomy';
import { parseOptionValues } from './backendOptions';
import type { AgentDraft } from './draft';
import { checkInstructions } from './personaEdit';
import { toolsEnabled, toolsRequested } from '@/shared/lib/permissionPolicy';

export type AgentField =
  | 'name'
  | 'avatar'
  | 'color'
  | 'tags'
  | 'backend'
  | 'effort'
  | 'accessProgram'
  | 'permissions'
  | 'autonomyIntervalMin'
  | 'persona';

const AGENT_FIELDS: readonly AgentField[] = [
  'name',
  'avatar',
  'color',
  'tags',
  'backend',
  'permissions',
  'autonomyIntervalMin',
  'persona',
];
export type AgentErrors = Partial<Record<AgentField, string>>;

export interface ValidationContext {
  backends: readonly BackendInfo[];
  /** 重複してはいけない名前（削除されていない他のエージェントと人間のプロフィール名） */
  takenNames: readonly string[];
}

export type DraftResult =
  { ok: true; input: AgentInput } | { ok: false; errors: AgentErrors; optionErrors: Record<string, string> };

function fieldErrors(draft: AgentDraft, ctx: ValidationContext): AgentErrors {
  const backend = ctx.backends.find((candidate) => candidate.id === draft.backend);
  const entries: Array<[AgentField, string | null]> = [
    ['name', checkMemberName(draft.name, ctx.takenNames)],
    ['avatar', checkAvatar(draft.avatar)],
    ['color', isHexColor(draft.color) ? null : tBrain('chooseColor')],
    ['tags', checkTags(draft.tags)],
    ['backend', draft.backend === '' ? tBrain('chooseBackend') : null],
    ['effort', checkEffort(backend, draft.model.trim(), draft.effort)],
    ['accessProgram', checkAccessProgram(backend, draft.model.trim(), draft.accessProgram)],
    ['autonomyIntervalMin', checkIntervalMin(draft.autonomyIntervalMin)],
    ['persona', checkInstructions(draft.persona.instructions)],
  ];
  return Object.fromEntries(entries.filter((entry): entry is [AgentField, string] => entry[1] !== null));
}

/** 保存用の入力（前後の空白を除き、タグの重複をまとめる） */
function toInput(draft: AgentDraft, backendOptions: Record<string, unknown>): AgentInput {
  return {
    name: draft.name.trim(),
    avatar: draft.avatar.trim(),
    color: draft.color,
    frame: draft.frame,
    tags: cleanTags(draft.tags),
    role: draft.role.trim(),
    personality: draft.personality.trim(),
    tone: draft.tone.trim(),
    voice: normalizeVoice(draft.voice),
    expertise: draft.expertise.trim(),
    backend: draft.backend,
    model: draft.model.trim(),
    backendOptions: withAccessProgram(withEffort(backendOptions, draft.effort), draft.accessProgram),
    permissions: draft.permissions,
    explicitPermissions: draft.explicitPermissions,
    unmentioned: draft.unmentioned,
    consultable: draft.consultable,
    canDelegate: draft.canDelegate,
    autonomyEnabled: draft.autonomyEnabled,
    autonomyIntervalMin: parseIntervalMin(draft.autonomyIntervalMin) ?? DEFAULT_INTERVAL_MIN,
    autonomyChannelId: draft.autonomyChannelId,
    autonomyMode: draft.autonomyMode,
    persona: normalizePersona(draft.persona) ?? draft.persona,
  };
}

/**
 * 入力中の値を、検証を通っていなくても AgentInput の形にする（プロンプトの計測や試聴など、保存しない確認用）。
 * 変換は保存と同じ。型の合わない固有設定は入れず、長すぎる仕事ルールはそのまま渡す（保存には validateAgentDraft を使う）
 */
export function draftToInput(draft: AgentDraft, backends: readonly BackendInfo[]): AgentInput {
  const backend = backends.find((candidate) => candidate.id === draft.backend);
  // バックエンドの一覧が届いていなければ、保存されていた設定をそのまま保つ
  return toInput(draft, backend ? parseOptionValues(backend.options, draft.optionValues).options : draft.storedOptions);
}

/** 入力を検証し、問題がなければ保存する形（AgentInput）にする */
export function validateAgentDraft(draft: AgentDraft, ctx: ValidationContext): DraftResult {
  const errors = fieldErrors(draft, ctx);
  const toolError = toolModelError(draft, ctx);
  if (toolError) errors.permissions = toolError;
  const backend = ctx.backends.find((candidate) => candidate.id === draft.backend);
  const optionErrors = backend ? parseOptionValues(backend.options, draft.optionValues).errors : {};
  if (Object.keys(errors).length > 0 || Object.keys(optionErrors).length > 0)
    return { ok: false, errors, optionErrors };
  return { ok: true, input: draftToInput(draft, ctx.backends) };
}

/** 保存で返ったエラー（CommandError.field）がどの入力のことか（分からなければ null。ダイアログの先頭の帯に出す） */
export function agentErrorField(code: ErrorCode | null, field: string | null): AgentField | null {
  if (code !== 'validation') return null;
  return AGENT_FIELDS.find((known) => known === field) ?? null;
}

function toolModelError(draft: AgentDraft, ctx: ValidationContext): string | null {
  const info = ctx.backends.find((candidate) => candidate.id === draft.backend);
  if (!info || !toolsRequested(info, draft.optionValues)) return null;
  return toolsEnabled(info, draft.model, draft.optionValues) ? null : tBrain('chooseToolModel');
}
