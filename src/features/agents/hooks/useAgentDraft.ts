import { useCallback, useMemo, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { useBackends } from '@/features/runtime';
import { useLanguage } from '@/shared/i18n';
import { permissionRole } from '@/shared/lib/permissionPolicy';
import type { Agent, AgentTemplate, BackendInfo, PermissionKey } from '@/shared/types/domain';
import {
  applyPreset,
  applyTemplate,
  changeBackend,
  changeModel,
  draftFromAgent,
  limitPermissions,
  newDraft,
} from '../model/draft';
import { changeOptionValues, loadStoredOptions, withoutBashConsent } from '../model/backendOptions';
import type { AgentDraft, DraftUpdate } from '../model/draft';
import { resolvePermissions, withPermission, withRolePermissions } from '../model/draftPermissions';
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

/** AI の一覧が届く前に開いたら、届いたときに保存済みの固有設定を入力値に写す（写さないと、保存で消える） */
function useLoadStoredOptions(values: AgentDraft, backends: readonly BackendInfo[], setDraft: SetDraft): void {
  if (loadStoredOptions(values, backends) !== values) setDraft((current) => loadStoredOptions(current, backends));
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
  useLoadStoredOptions(values, backends, setDraft);
  const change = useCallback((next: (current: AgentDraft) => AgentDraft) => {
    setEdited(true);
    setDraft(next);
  }, []);
  const update: DraftUpdate = useCallback(
    (key, value) => {
      if (key === 'effort' || key === 'optionValues') setBackendEdited(true);
      change((current) => {
        const next = { ...current, [key]: value };
        return key === 'optionValues' ? changeOptionValues(current, next.optionValues, backends) : next;
      });
    },
    [change, backends],
  );
  const setPermission = (key: PermissionKey, checked: boolean) =>
    change((current) => withPermission(resolvePermissions(current, agent, templates), key, checked));
  const resetPermissions = () => change((current) => withRolePermissions(current, templates));
  const templateId = permissionRole(templates, values.tags)?.id ?? null;
  /** 作成するときの最初の役割を選ぶ（保存済みの人の役割はチャンネルごとで、左の一覧で変える） */
  const chooseTemplate = (template: AgentTemplate) => {
    if (agent) return;
    const changed = template.id !== templateId;
    setReplaced(edited && changed);
    setEdited(false);
    setPersonaRevision((revision) => revision + 1);
    setDraft((current) => {
      const next = {
        ...applyTemplate(current, template, backendEdited ? [] : backends),
        ...(current.explicitPermissions.length > 0 ? { permissions: current.permissions } : {}),
      };
      // 役割が変われば、隔離なし実行（Windows の Bash）の同意は引き継がない
      return changed ? withoutBashConsent(next) : next;
    });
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
    update,
    setBackend,
    setModel,
    setPermission,
    resetPermissions,
    chooseTemplate,
    choosePreset,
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
  const copy = target.mode === 'create' ? target.copy : undefined;
  // 役割の決まらない人の複製は、先頭のテンプレート（作業者）の広い権限で始めず、役割なしで始める
  const created = newDraft(template ?? (copy ? undefined : templates[0]), backends, agentCount);
  // 複製は見た目と人格を当てはめる。AI・権限・振る舞いは役割の初期値で、権限は元の人の範囲に絞る
  return copy ? applyRecipe(limitPermissions(created, copy.source, templates, backends), copy.recipe) : created;
}
