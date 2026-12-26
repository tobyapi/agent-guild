// エージェント編集画面の入力中の値（AgentDraft）と、その作り方・変え方。
import { DEFAULT_VOICE, normalizeVoice } from '@/shared/lib/voice';
import { presetColor } from '@/shared/lib/colors';
import { accessProgramFrom, checkAccessProgram, checkEffort, effortFrom } from '@/shared/lib/models';
import { PERMISSION_ORDER, permissionRuleProblem } from '@/shared/lib/permissions';
import { hasBashConsent, missingRequiredPermissions } from '@/shared/lib/permissionPolicy';
import { defaultPersona } from '@/shared/lib/persona';
import type { Agent, AgentTemplate, AgentTemplateDefaults, BackendInfo } from '@/shared/types/domain';
import { DEFAULT_INTERVAL_MIN } from './autonomy';
import { loadStoredOptions } from './backendOptions';
import { permissionsInRole, resolvePermissions } from './draftPermissions';
import type { AgentDraft } from './draftTypes';
import { presetPersona } from './presets';
import type { AgentPreset } from './presets';

export type { AgentDraft, DraftUpdate } from './draftTypes';

/** テンプレートが届いていないときの既定値（何も許さず、話しかけられたら答える） */
const BLANK_DEFAULTS: AgentTemplateDefaults = {
  tags: [],
  role: '',
  expertise: '',
  permissions: {
    webSearch: false,
    webFetch: false,
    readFiles: false,
    readAnywhere: false,
    writeFiles: false,
    writeAnywhere: false,
    runCommands: false,
    skills: false,
  },
  unmentioned: 'answer',
  consultable: false,
  canDelegate: false,
  autonomyEnabled: false,
};

/** テンプレートの既定値を入力中の値の形にする（配列とオブジェクトは写しにして、テンプレートを書き換えない） */
function fromDefaults(defaults: AgentTemplateDefaults): Pick<AgentDraft, keyof AgentTemplateDefaults> {
  return { ...defaults, tags: [...defaults.tags], permissions: { ...defaults.permissions } };
}

/** 権限をそのまま使えるバックエンドを優先し、その中で準備済みのものから選ぶ（明示したオフを守れず実行を断るものは後回し）。 */
function withCompatibleBackend(draft: AgentDraft, backends: readonly BackendInfo[]): AgentDraft {
  const runnable = backends.filter(
    (backend) => missingRequiredPermissions(draft.permissions, backend, '', {}, draft.explicitPermissions).length === 0,
  );
  const compatible = runnable.filter(
    (backend) =>
      // 道具の利用を切り替えるバックエンドは、有効にするまで会話専用。権限を使う役割では、有効になっている前提で選ばない
      (backend.toolsOption === null || !PERMISSION_ORDER.some((key) => draft.permissions[key])) &&
      // 新規選択では Windows の Bash に同意したものとして扱わない。
      (!draft.permissions.runCommands ||
        hasBashConsent(backend, draft.backend === backend.id ? draft.optionValues : {})) &&
      PERMISSION_ORDER.every((key) => !draft.permissions[key] || backend.capabilities[key]) &&
      permissionRuleProblem(backend, draft.permissions) === null,
  );
  const choices = [compatible, runnable, backends].find((group) => group.length > 0) ?? [];
  const backend = choices.find((candidate) => candidate.status === 'ready') ?? choices[0];
  return backend ? changeBackend(draft, backend.id) : draft;
}

/**
 * テンプレートの既定値（タグ・担当・得意分野・権限・振る舞い・自発活動）を一括で入れる。入力済みの値も上書きする
 * （権限は、この画面で操作していれば保ち、複製なら元の人の範囲に絞る）。バックエンドは、その残る権限で選ぶ。作成時だけ使う
 */
export function applyTemplate(
  draft: AgentDraft,
  template: AgentTemplate | undefined,
  backends: readonly BackendInfo[] = [],
): AgentDraft {
  const defaults = fromDefaults(template?.defaults ?? BLANK_DEFAULTS);
  const permissions = permissionsInRole(draft, defaults.permissions);
  return withCompatibleBackend({ ...draft, ...defaults, permissions }, backends);
}

export function newDraft(
  template: AgentTemplate | undefined,
  backends: readonly BackendInfo[],
  colorIndex: number,
): AgentDraft {
  const blank: AgentDraft = {
    name: '',
    avatar: '🤖',
    color: presetColor(colorIndex),
    frame: '',
    personality: '',
    tone: '',
    voice: { ...DEFAULT_VOICE },
    backend: '',
    model: '',
    effort: '',
    accessProgram: '',
    optionValues: {},
    storedOptions: {},
    optionsLoaded: true,
    explicitPermissions: [],
    permissionsEdited: false,
    permissionLimit: null,
    legacyPermissions: false,
    autonomyIntervalMin: String(DEFAULT_INTERVAL_MIN),
    autonomyChannelId: null,
    autonomyMode: 'activity',
    persona: defaultPersona(),
    ...fromDefaults(BLANK_DEFAULTS),
  };
  return applyTemplate(blank, template, backends);
}

/** 複製の元の人の権限（explicitPermissions は利用者が明示した項目） */
export type PermissionSource = Pick<AgentDraft, 'permissions'> & Partial<Pick<AgentDraft, 'explicitPermissions'>>;

/** 作成の下書きの権限を、複製の元の人の範囲に絞る。元の人が明示してオフにした項目は、明示したまま引き継ぐ */
export function limitPermissions(
  draft: AgentDraft,
  source: PermissionSource,
  templates: readonly AgentTemplate[],
  backends: readonly BackendInfo[],
): AgentDraft {
  const { permissions: limit, explicitPermissions = [] } = source;
  const limited = resolvePermissions({ ...draft, permissionLimit: { ...limit } }, null, templates);
  return withCompatibleBackend(
    { ...limited, explicitPermissions: explicitPermissions.filter((key) => !limit[key]) },
    backends,
  );
}

export function draftFromAgent(agent: Agent, backends: readonly BackendInfo[]): AgentDraft {
  const draft: AgentDraft = {
    name: agent.name,
    avatar: agent.avatar,
    color: agent.color,
    frame: agent.frame,
    tags: agent.tags,
    role: agent.role,
    personality: agent.personality,
    tone: agent.tone,
    voice: normalizeVoice(agent.voice),
    expertise: agent.expertise,
    backend: agent.backend,
    model: agent.model,
    effort: effortFrom(agent.backendOptions),
    accessProgram: accessProgramFrom(agent.backendOptions),
    optionValues: {},
    storedOptions: agent.backendOptions,
    optionsLoaded: false,
    permissions: agent.permissions,
    explicitPermissions: agent.explicitPermissions ?? [],
    permissionsEdited: false,
    permissionLimit: null,
    legacyPermissions: agent.legacyPermissions ?? false,
    unmentioned: agent.unmentioned,
    consultable: agent.consultable,
    canDelegate: agent.canDelegate,
    autonomyEnabled: agent.autonomyEnabled,
    autonomyIntervalMin: String(agent.autonomyIntervalMin),
    autonomyChannelId: agent.autonomyChannelId,
    autonomyMode: agent.autonomyMode,
    persona: structuredClone(agent.persona),
  };
  return loadStoredOptions(draft, backends);
}

/** 人格の書き出し例を流し込む（設定の値には触れない） */
export function applyPreset(draft: AgentDraft, preset: AgentPreset): AgentDraft {
  const { name, avatar, color, role, expertise } = preset.values;
  return { ...draft, name, avatar, color, role, expertise, ...presetPersona(preset.values) };
}

/** バックエンドを変える。モデル・推論の深さ・利用枠・固有設定はバックエンドごとに違うので既定に戻す */
export function changeBackend(draft: AgentDraft, backend: string): AgentDraft {
  if (draft.backend === backend) return draft;
  const options = { effort: '', accessProgram: '', optionValues: {}, storedOptions: {}, optionsLoaded: true };
  return { ...draft, backend, model: '', ...options };
}

/** モデルを変える。いまの推論の深さ・利用枠が新しいモデルで選べなければ既定に戻す */
export function changeModel(draft: AgentDraft, model: string, backend: BackendInfo | undefined): AgentDraft {
  const effort = checkEffort(backend, model, draft.effort) === null ? draft.effort : '';
  const accessProgram = checkAccessProgram(backend, model, draft.accessProgram) === null ? draft.accessProgram : '';
  return { ...draft, model, effort, accessProgram };
}
