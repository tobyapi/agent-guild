import { useCallback, useMemo, useState } from 'react';
import { useBackends } from '@/features/runtime';
import { permissionRole, rolePermissions } from '@/shared/lib/permissionPolicy';
import { PERMISSION_ORDER } from '@/shared/lib/permissions';
import type { Agent, AgentTemplate, BackendInfo } from '@/shared/types/domain';
import {
  applyPreset,
  applyTemplate,
  changeBackend,
  changeModel,
  changeRole,
  draftFromAgent,
  newDraft,
  putHeadTag,
} from '../model/draft';
import type { AgentDraft, DraftUpdate } from '../model/draft';
import type { AgentPreset } from '../model/presets';
import type { EditorTarget } from '../store';
import { useAllAgents, useTemplates } from './useAgents';

export function useAgentDraft(target: EditorTarget) {
  const agents = useAllAgents();
  const backends = useBackends();
  const templates = useTemplates();
  const agent: Agent | null =
    target.mode === 'edit' ? (agents.find((candidate) => candidate.id === target.agentId) ?? null) : null;
  const [values, setDraft] = useState(() => initialDraft(target, agent, templates, backends, agents.length));
  const [permissionsEdited, setPermissionsEdited] = useState(false);
  const [edited, setEdited] = useState(false);
  const [replaced, setReplaced] = useState(false);
  const [backendEdited, setBackendEdited] = useState(false);
  const [personaRevision, setPersonaRevision] = useState(0);
  const change = useCallback((next: (current: AgentDraft) => AgentDraft) => {
    setEdited(true);
    setDraft(next);
  }, []);
  const update: DraftUpdate = useCallback(
    (key, value) => {
      if (key === 'permissions') setPermissionsEdited(true);
      if (key === 'effort' || key === 'optionValues') setBackendEdited(true);
      change((current) => ({ ...current, [key]: value }));
    },
    [change],
  );
  const templateId = permissionRole(templates, values.tags)?.id ?? null;
  const chooseTemplate = (template: AgentTemplate) => {
    setReplaced(!agent && edited && template.id !== templateId);
    setEdited(false);
    if (!agent) setPersonaRevision((revision) => revision + 1);
    setDraft((current) =>
      agent
        ? changeRole(current, template, templates)
        : {
            ...applyTemplate(current, template, backendEdited ? [] : backends),
            ...(permissionsEdited ? { permissions: current.permissions } : {}),
          },
    );
  };
  const choosePreset = (preset: AgentPreset) => {
    setPersonaRevision((revision) => revision + 1);
    change((current) => applyPreset(current, preset));
  };
  const setBackend = (backend: string) => {
    setBackendEdited(true);
    change((current) => changeBackend(current, backend));
  };
  const setModel = (model: string) => {
    setBackendEdited(true);
    change((current) =>
      changeModel(
        current,
        model,
        backends.find((backend) => backend.id === current.backend),
      ),
    );
  };
  const draft = useMemo(
    () => resolvePermissions(values, agent, permissionsEdited, templates),
    [agent, permissionsEdited, values, templates],
  );
  return {
    agent,
    draft,
    templateId,
    replaced,
    personaRevision,
    update,
    setBackend,
    setModel,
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
  const headTag = target.mode === 'create' ? target.headTag : undefined;
  const created = newDraft(template ?? (headTag ? undefined : templates[0]), backends, agentCount);
  return headTag ? putHeadTag(created, headTag) : created;
}

function resolvePermissions(
  draft: AgentDraft,
  agent: Agent | null,
  permissionsEdited: boolean,
  templates: readonly AgentTemplate[],
): AgentDraft {
  if (agent) {
    const legacyPermissions =
      agent.legacyPermissions === true &&
      agent.backend === draft.backend &&
      PERMISSION_ORDER.every((key) => agent.permissions[key] === draft.permissions[key]);
    return draft.legacyPermissions === legacyPermissions ? draft : { ...draft, legacyPermissions };
  }
  return permissionsEdited ? draft : { ...draft, permissions: rolePermissions(templates, draft.tags) };
}
