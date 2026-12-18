import { useCallback, useMemo, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { useBackends } from '@/features/runtime';
import { useLanguage } from '@/shared/i18n';
import { permissionRole, rolePermissions } from '@/shared/lib/permissionPolicy';
import type { Agent, AgentTemplate, BackendInfo, PermissionKey } from '@/shared/types/domain';
import {
  applyPreset,
  applyTemplate,
  changeBackend,
  changeModel,
  changeRole,
  draftFromAgent,
  followsRoleTexts,
  newDraft,
  offerRoleTexts,
  putHeadTag,
  releaseRoleTexts,
  setRoleTextsFollowed,
} from '../model/draft';
import { resetRoleConsent } from '../model/backendOptions';
import type { AgentDraft, DraftUpdate, RoleFollow } from '../model/draft';
import { resolvePermissions, withPermission } from '../model/draftPermissions';
import { followPresetLanguage } from '../model/personas/presetLanguage';
import { applyRecipe } from '../model/recipe';
import type { AgentPreset } from '../model/presets';
import type { EditorTarget } from '../store';
import { useAllAgents, useTemplates } from './useAgents';

type SetDraft = Dispatch<SetStateAction<AgentDraft>>;
type Change = (next: (current: AgentDraft) => AgentDraft) => void;

/** バックエンドとモデルの選び直し（選んだら、作成時に役割を変えてもバックエンドを選び直さない） */
function backendSetters(change: Change, backends: readonly BackendInfo[], markEdited: () => void) {
  return {
    setBackend: (backend: string) => {
      markEdited();
      change((current) => changeBackend(current, backend));
    },
    setModel: (model: string) => {
      markEdited();
      change((current) =>
        changeModel(
          current,
          model,
          backends.find((backend) => backend.id === current.backend),
        ),
      );
    },
  };
}

/** 画面の言語を切り替えたら、プリセットそのままの性格・口調を新しい言語の文面へ移す（書き換えた文面は保つ） */
function useFollowPresetLanguage(setDraft: SetDraft): void {
  const language = useLanguage();
  const [presetLanguage, setPresetLanguage] = useState(language);
  if (presetLanguage !== language) {
    setPresetLanguage(language);
    setDraft((current) => followPresetLanguage(current, presetLanguage, language));
  }
}

/**
 * 編集時の役割変更。担当・得意分野は書いてある文面を保ち、新しい役割の初期値に合わせるかを尋ねる
 * （前の役割に合わせたまま別の役割へ変えるときは、先に合わせる前の文面へ戻す）
 */
function useRoleChange(values: AgentDraft, setDraft: SetDraft, templates: readonly AgentTemplate[]) {
  const [roleFollow, setRoleFollow] = useState<RoleFollow | null>(null);
  const changeAgentRole = (template: AgentTemplate, current: string | null) => {
    if (template.id === current) {
      setDraft(resetRoleConsent(values, changeRole(values, template, templates)));
      return;
    }
    const next = resetRoleConsent(values, changeRole(releaseRoleTexts(values, roleFollow), template, templates));
    setDraft(next);
    setRoleFollow(offerRoleTexts(next, template));
  };
  /** 合わせる（on）・合わせる前の文面に戻す（off）。変えた先の draft を返す */
  const followRoleTexts = (on: boolean): AgentDraft | null => {
    if (!roleFollow) return null;
    const result = setRoleTextsFollowed(values, roleFollow, on);
    setRoleFollow(result.follow);
    return result.draft;
  };
  const roleTextsFollowed = roleFollow !== null && followsRoleTexts(values, roleFollow);
  return { roleFollow, roleTextsFollowed, changeAgentRole, followRoleTexts };
}

export function useAgentDraft(target: EditorTarget) {
  const agents = useAllAgents();
  const backends = useBackends();
  const templates = useTemplates();
  const agent: Agent | null =
    target.mode === 'edit' ? (agents.find((candidate) => candidate.id === target.agentId) ?? null) : null;
  const [values, setDraft] = useState(() => initialDraft(target, agent, templates, backends, agents.length));
  const [edited, setEdited] = useState(false);
  const [replaced, setReplaced] = useState(false);
  const [backendEdited, setBackendEdited] = useState(false);
  const [personaRevision, setPersonaRevision] = useState(0);
  useFollowPresetLanguage(setDraft);
  const role = useRoleChange(values, setDraft, templates);
  const change = useCallback((next: (current: AgentDraft) => AgentDraft) => {
    setEdited(true);
    setDraft(next);
  }, []);
  const update: DraftUpdate = useCallback(
    (key, value) => {
      if (key === 'effort' || key === 'optionValues') setBackendEdited(true);
      change((current) => resetRoleConsent(current, { ...current, [key]: value }));
    },
    [change],
  );
  const setPermission = (key: PermissionKey, checked: boolean) =>
    change((current) => withPermission(resolvePermissions(current, agent, templates), key, checked));
  const resetPermissions = () =>
    change((current) => ({
      ...current,
      permissions: rolePermissions(templates, current.tags),
      explicitPermissions: [],
    }));
  const templateId = permissionRole(templates, values.tags)?.id ?? null;
  const chooseTemplate = (template: AgentTemplate) => {
    setReplaced(!agent && edited && template.id !== templateId);
    setEdited(false);
    if (agent) {
      role.changeAgentRole(template, templateId);
      return;
    }
    setPersonaRevision((revision) => revision + 1);
    // 役割が変われば、隔離なし実行（Windows の Bash）の同意は引き継がない
    setDraft((current) =>
      resetRoleConsent(current, {
        ...applyTemplate(current, template, backendEdited ? [] : backends),
        ...(current.explicitPermissions.length > 0 ? { permissions: current.permissions } : {}),
      }),
    );
  };
  const followRoleTexts = (on: boolean) => {
    const next = role.followRoleTexts(on);
    if (next) change(() => next);
  };
  const choosePreset = (preset: AgentPreset) => {
    setPersonaRevision((revision) => revision + 1);
    change((current) => applyPreset(current, preset));
  };
  const { setBackend, setModel } = backendSetters(change, backends, () => setBackendEdited(true));
  const draft = useMemo(() => resolvePermissions(values, agent, templates), [agent, values, templates]);
  return {
    agent,
    draft,
    templateId,
    replaced,
    personaRevision,
    /** 編集中に役割を変えたあとの、担当・得意分野を合わせるかの問い（尋ねないときは null） */
    roleFollow: role.roleFollow,
    roleTextsFollowed: role.roleTextsFollowed,
    update,
    setBackend,
    setModel,
    setPermission,
    resetPermissions,
    chooseTemplate,
    choosePreset,
    followRoleTexts,
  };
}

function initialDraft(
  target: EditorTarget,
  agent: Agent | null,
  templates: readonly AgentTemplate[],
  backends: readonly BackendInfo[],
  agentCount: number,
): AgentDraft {
  if (agent) return draftFromAgent(agent, backends);
  const template = templates.find((candidate) => target.mode === 'create' && candidate.id === target.templateId);
  const headTag = target.mode === 'create' ? target.headTag : undefined;
  const created = newDraft(template ?? (headTag ? undefined : templates[0]), backends, agentCount);
  const tagged = headTag ? putHeadTag(created, headTag) : created;
  // 複製・レシピから開いたときは、見た目と人格を当てはめる（AI・権限・振る舞いはテンプレートの初期値のまま）
  return target.mode === 'create' && target.recipe ? applyRecipe(tagged, target.recipe) : tagged;
}
