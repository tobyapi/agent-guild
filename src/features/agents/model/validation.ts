// エージェントの入力の検証と AgentInput への変換（docs/design.md §2 入力規則。正はサーバの validation）。
import { normalizeVoice, voiceProblem } from '@/shared/lib/voice';
import type { VoiceProblem } from '@/shared/lib/voice';
import { tVoice } from '../i18n/voice';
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
import { rolePermissions, toolsEnabled, toolsRequested } from '@/shared/lib/permissionPolicy';
import type { AgentTemplate } from '@/shared/types/domain';

export type AgentField =
  | 'voice'
  | 'name'
  | 'avatar'
  | 'color'
  | 'tags'
  | 'backend'
  | 'effort'
  | 'accessProgram'
  | 'permissions'
  | 'autonomyIntervalMin';

const AGENT_FIELDS: readonly AgentField[] = [
  'voice',
  'name',
  'avatar',
  'color',
  'tags',
  'backend',
  'permissions',
  'autonomyIntervalMin',
];
export type AgentErrors = Partial<Record<AgentField, string>>;

export interface ValidationContext {
  backends: readonly BackendInfo[];
  templates: readonly AgentTemplate[];
  /** 重複してはいけない名前（削除されていない他のエージェントと人間のプロフィール名） */
  takenNames: readonly string[];
}

export type DraftResult =
  { ok: true; input: AgentInput } | { ok: false; errors: AgentErrors; optionErrors: Record<string, string> };

function voiceError(problem: VoiceProblem | null): string | null {
  return problem === null ? null : tVoice(problem);
}

function fieldErrors(draft: AgentDraft, ctx: ValidationContext): AgentErrors {
  const backend = ctx.backends.find((candidate) => candidate.id === draft.backend);
  const entries: Array<[AgentField, string | null]> = [
    ['voice', voiceError(voiceProblem(draft.voice))],
    ['name', checkMemberName(draft.name, ctx.takenNames)],
    ['avatar', checkAvatar(draft.avatar)],
    ['color', isHexColor(draft.color) ? null : tBrain('chooseColor')],
    ['tags', checkTags(draft.tags)],
    ['backend', draft.backend === '' ? tBrain('chooseBackend') : null],
    ['effort', checkEffort(backend, draft.model.trim(), draft.effort)],
    ['accessProgram', checkAccessProgram(backend, draft.model.trim(), draft.accessProgram)],
    ['autonomyIntervalMin', checkIntervalMin(draft.autonomyIntervalMin)],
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
    unmentioned: draft.unmentioned,
    consultable: draft.consultable,
    canDelegate: draft.canDelegate,
    autonomyEnabled: draft.autonomyEnabled,
    autonomyIntervalMin: parseIntervalMin(draft.autonomyIntervalMin) ?? DEFAULT_INTERVAL_MIN,
    autonomyChannelId: draft.autonomyChannelId,
  };
}

/** 入力を検証し、問題がなければ保存する形（AgentInput）にする */
export function validateAgentDraft(draft: AgentDraft, ctx: ValidationContext): DraftResult {
  // 権限は役割だけで決める（バックエンドでは変えない。Rust の保存時の正規化と同じ）
  draft = { ...draft, permissions: rolePermissions(ctx.templates, draft.tags) };
  const errors = fieldErrors(draft, ctx);
  const toolError = toolModelError(draft, ctx);
  if (toolError) errors.permissions = toolError;
  const backend = ctx.backends.find((candidate) => candidate.id === draft.backend);
  const parsed = backend ? parseOptionValues(backend.options, draft.optionValues) : null;
  const optionErrors = parsed?.errors ?? {};
  if (Object.keys(errors).length > 0 || Object.keys(optionErrors).length > 0)
    return { ok: false, errors, optionErrors };
  // バックエンドの一覧が届いていなければ、保存されていた設定をそのまま保つ
  return { ok: true, input: toInput(draft, parsed?.options ?? draft.storedOptions) };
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
