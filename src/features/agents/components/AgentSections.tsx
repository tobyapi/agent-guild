import { useState } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';
import { BackendTag, useAgentActivity, useBackend } from '@/features/runtime';
import { MemberAvatar } from '@/features/frames';
import { cx } from '@/shared/lib/cx';
import { Button, Icon, SideRow, SideSection, VisuallyHidden } from '@/shared/ui';
import type { Agent, Channel, RoleName } from '@/shared/types/domain';
import { tEditor } from '../i18n/editor';
import { tRoles } from '../i18n/roles';
import { useActiveAgents, useTemplates } from '../hooks/useAgents';
import { groupByRole, neighborRole } from '../model/groups';
import type { RoleGroup } from '../model/groups';
import { openAgentCreator, openAgentEditor } from '../store';
import { AccentMark } from './AccentMark';
import { PrimaryTagBadge } from './TagBadge';
import styles from './AgentSections.module.css';

/** ドラッグ中のエージェントの ID を運ぶ型（ほかのドラッグ＝ファイルや文字は受けない） */
const AGENT_DRAG_TYPE = 'application/x-guild-agent';

/** 役割を変える（今のチャンネルの、その人の行だけ。null は役割なし） */
export type ChangeRole = (agentId: string, role: RoleName | null) => Promise<void>;

export interface AgentSectionsProps {
  /** 今開いているチャンネル（区分はこのチャンネルでの役割。なければ先頭タグからの既定で並べ、変えられない） */
  channel: Channel | null;
  onChangeRole?: ChangeRole;
}

/**
 * サイドバーのエージェント: 今のチャンネルでの役割ごとに「マネージャー → 作業者 → 専門家 → 発案者 → 役割なし」の区画を並べ、
 * その下に作成の入口［＋ エージェントを追加］。行を別の区画へドラッグするか、行で Alt+↑/↓ を押すと、
 * そのチャンネルでのその人の役割が変わる。肩書き（先頭タグ）は札として行に出す。行を押すと編集ダイアログを開く
 */
export function AgentSections({ channel, onChangeRole }: AgentSectionsProps) {
  const agents = useActiveAgents();
  const templates = useTemplates();
  // 見出し（役割なし）は言語で変わるので、描画のたびに求める（数は少ない）
  const groups = groupByRole(agents, channel, templates);
  const change = channel && onChangeRole ? onChangeRole : undefined;
  return (
    <div aria-label={channel ? tRoles('rolesOf', { channel: channel.name }) : undefined} role="group">
      {groups.map((group) => (
        <AgentSection key={group.role ?? ''} group={group} onChangeRole={change} />
      ))}
      <Button variant="ghost" size="sm" className={styles.add} onClick={() => openAgentCreator(null)}>
        <Icon name="plus" />
        {tEditor('addAgent')}
      </Button>
    </div>
  );
}

/** 区画の「＋」: その役割の役割表から作る（役割なしは出さない） */
function addAction(group: RoleGroup): { run: () => void; label: string } | undefined {
  const { template } = group;
  if (!template) return undefined;
  return {
    run: () => openAgentCreator(template.id),
    label: tEditor('createFromTemplate', { label: template.label }),
  };
}

function hasAgent(event: DragEvent): boolean {
  return event.dataTransfer.types.includes(AGENT_DRAG_TYPE);
}

function AgentSection({ group, onChangeRole }: { group: RoleGroup; onChangeRole?: ChangeRole }) {
  const { agents } = group;
  const add = addAction(group);
  const [over, setOver] = useState(false);
  const accept = (event: DragEvent) => {
    if (!onChangeRole || !hasAgent(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setOver(true);
  };
  const drop = (event: DragEvent) => {
    setOver(false);
    const id = onChangeRole && hasAgent(event) ? event.dataTransfer.getData(AGENT_DRAG_TYPE) : '';
    if (!id) return;
    event.preventDefault();
    // 同じ区分へは落とさない。ただし前のスイッチのままの「役割なし」の人は、落とすと全部オフの行になる
    if (!agents.some((agent) => agent.id === id) || group.oldSwitches.has(id)) void onChangeRole?.(id, group.role);
  };
  return (
    <div
      className={cx(styles.dropZone, over && styles.dropOver)}
      data-role={group.role ?? 'none'}
      onDragOver={accept}
      onDragEnter={accept}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <SideSection
        title={group.label}
        mark={<AccentMark accent={group.accent} />}
        count={agents.length}
        onAdd={add?.run}
        addLabel={add?.label}
        isEmpty={agents.length === 0}
        emptyText={onChangeRole ? tRoles('dropHere') : undefined}
      >
        {agents.map((agent) => (
          <AgentRow
            key={agent.id}
            agent={agent}
            role={group.role}
            oldSwitches={group.oldSwitches.has(agent.id)}
            onChangeRole={onChangeRole}
          />
        ))}
      </SideSection>
    </div>
  );
}

/** Alt+↑/↓ で隣の区画へ。動いた行は描き直されるので、同じ人の行へフォーカスを戻す */
function moveByKey(event: KeyboardEvent, agentId: string, role: RoleName | null, onChangeRole?: ChangeRole): void {
  if (!onChangeRole || !event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
  const next = neighborRole(role, event.key === 'ArrowUp' ? -1 : 1);
  event.preventDefault();
  if (next === undefined) return;
  void onChangeRole(agentId, next).then(() => {
    // 描き直しが済んでから探す
    window.setTimeout(() => {
      const rows = document.querySelectorAll<HTMLElement>('[data-agent-row]');
      [...rows].find((candidate) => candidate.dataset.agentRow === agentId)?.focus();
    }, 0);
  });
}

interface AgentRowProps {
  agent: Agent;
  role: RoleName | null;
  /** 役割なしだが前のスイッチのまま（名前なしでも返事することがある） */
  oldSwitches: boolean;
  onChangeRole?: ChangeRole;
}

function AgentRow({ agent, role, oldSwitches, onChangeRole }: AgentRowProps) {
  const activity = useAgentActivity(agent.id);
  const backend = useBackend(agent.backend);
  const backendDown = backend !== undefined && backend.status !== 'ready';
  const movable = onChangeRole !== undefined;
  return (
    <li
      draggable={movable}
      onDragStart={(event) => {
        event.dataTransfer.setData(AGENT_DRAG_TYPE, agent.id);
        event.dataTransfer.effectAllowed = 'move';
      }}
    >
      <SideRow
        leading={
          <MemberAvatar
            avatar={agent.avatar}
            name={agent.name}
            color={agent.color}
            frame={agent.frame}
            size="sm"
            busy={activity !== undefined}
          />
        }
        label={
          <>
            {agent.name}
            {activity && <VisuallyHidden>{tEditor('busyActivity', { detail: activity.detail })}</VisuallyHidden>}
            {movable && <VisuallyHidden>{tRoles('moveHint')}</VisuallyHidden>}
          </>
        }
        trailing={
          <span className={styles.trailing}>
            {oldSwitches && (
              <span className={styles.oldSwitches} title={tRoles('oldSwitchesHint')} data-old-switches="">
                {tRoles('oldSwitches')}
              </span>
            )}
            <PrimaryTagBadge tags={agent.tags} />
            <BackendTag backendId={agent.backend} />
          </span>
        }
        title={activity?.detail ?? (backendDown ? backend.statusMessage : undefined)}
        active={activity !== undefined}
        dimmed={backendDown}
        onClick={() => openAgentEditor(agent.id)}
        onKeyDown={(event) => moveByKey(event, agent.id, role, onChangeRole)}
        data-agent-row={agent.id}
        className={styles.agentRow}
      />
    </li>
  );
}
