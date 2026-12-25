import { useState } from 'react';
import type { DragEvent } from 'react';
import { BackendTag, useAgentActivity, useBackend } from '@/features/runtime';
import { MemberAvatar } from '@/features/frames';
import { cx } from '@/shared/lib/cx';
import { Badge, Button, Icon, SideRow, SideSection, VisuallyHidden } from '@/shared/ui';
import type { Agent, Channel } from '@/shared/types/domain';
import { tEditor } from '../i18n/editor';
import { tRoles } from '../i18n/roles';
import { useActiveAgents, useTemplates } from '../hooks/useAgents';
import { groupByRole } from '../model/groups';
import type { RoleGroup } from '../model/groups';
import { AGENT_DRAG_TYPE, changesRole, hasAgent, moveByKey, setRowDragImage, zoneKey } from '../model/agentDrag';
import type { ChangeRole, DragState, SetDrag } from '../model/agentDrag';
import { openAgentCreator, openAgentEditor } from '../store';
import { AccentMark } from './AccentMark';
import styles from './AgentSections.module.css';

export type { ChangeRole } from '../model/agentDrag';

export interface AgentSectionsProps {
  /** 今開いているチャンネル（区分はこのチャンネルでの役割。なければ先頭タグからの既定で並べ、変えられない） */
  channel: Channel | null;
  onChangeRole?: ChangeRole;
}

/**
 * サイドバーのエージェント: 今のチャンネルでの役割ごとに「マネージャー → 作業者 → 専門家 → 発案者 → 役割なし」の区画を並べ、
 * その下に作成の入口［＋ エージェントを追加］。行を別の区画へドラッグするか、行で Alt+↑/↓ を押すと、
 * そのチャンネルでのその人の役割が変わる。行の札はそのチャンネルでの役割（区画の見出しと同じ言葉・色。役割なしは札なし）。
 * タグは行に出さない（編集画面にだけ残る）。行を押すと編集ダイアログを開く
 */
export function AgentSections({ channel, onChangeRole }: AgentSectionsProps) {
  const agents = useActiveAgents();
  const templates = useTemplates();
  // 見出し（役割なし）は言語で変わるので、描画のたびに求める（数は少ない）
  const groups = groupByRole(agents, channel, templates);
  const change = channel && onChangeRole ? onChangeRole : undefined;
  // ドラッグ中の人と、今その上にいる区画（dragover の間は getData で読めないので、ここで持つ）
  const [drag, setDrag] = useState<DragState | null>(null);
  return (
    <div aria-label={channel ? tRoles('rolesOf', { channel: channel.name }) : undefined} role="group">
      {groups.map((group) => (
        <AgentSection key={group.role ?? ''} group={group} onChangeRole={change} drag={drag} setDrag={setDrag} />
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

interface AgentSectionProps {
  group: RoleGroup;
  onChangeRole?: ChangeRole;
  drag: DragState | null;
  setDrag: SetDrag;
}

function AgentSection({ group, onChangeRole, drag, setDrag }: AgentSectionProps) {
  const { agents } = group;
  const add = addAction(group);
  const key = zoneKey(group.role);
  const over = drag?.over === key;
  // 落とせる区画の上にいる間は、末尾に1行分の空きを作ってほかの行を押し下げる（重ねない）
  const slot = over && drag !== null && !agents.some((agent) => agent.id === drag.agentId);
  const accept = (event: DragEvent) => {
    if (!onChangeRole || !hasAgent(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (!over) setDrag((prev) => (prev ? { ...prev, over: key } : prev));
  };
  const leave = (event: DragEvent<HTMLElement>) => {
    // 区画の中の子へ移っただけなら離れていない（ここで消すと空きが出たり消えたりして行が揺れる）
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) return;
    setDrag((prev) => (prev?.over === key ? { ...prev, over: null } : prev));
  };
  const drop = (event: DragEvent) => {
    setDrag(() => null);
    const id = onChangeRole && hasAgent(event) ? event.dataTransfer.getData(AGENT_DRAG_TYPE) : '';
    if (!id) return;
    event.preventDefault();
    if (changesRole(group, id)) void onChangeRole?.(id, group.role);
  };
  return (
    <div
      className={cx(styles.dropZone, over && styles.dropOver)}
      data-role={key}
      data-drop-over={over ? '' : undefined}
      onDragOver={accept}
      onDragEnter={accept}
      onDragLeave={leave}
      onDrop={drop}
    >
      <SideSection
        title={group.label}
        mark={<AccentMark accent={group.accent} />}
        count={agents.length}
        onAdd={add?.run}
        addLabel={add?.label}
        isEmpty={agents.length === 0 && !slot}
        emptyText={onChangeRole ? tRoles('dropHere') : undefined}
      >
        {agents.map((agent) => (
          <AgentRow
            key={agent.id}
            agent={agent}
            group={group}
            oldSwitches={group.oldSwitches.has(agent.id)}
            onChangeRole={onChangeRole}
            dragging={drag?.agentId === agent.id}
            setDrag={setDrag}
          />
        ))}
        {slot && <li className={styles.dropSlot} aria-hidden="true" data-drop-slot="" />}
      </SideSection>
    </div>
  );
}

interface AgentRowProps {
  agent: Agent;
  /** いる区画（role が役割。札は見出しと同じ label・accent で出す） */
  group: Pick<RoleGroup, 'role' | 'label' | 'accent'>;
  /** 役割なしだが前のスイッチのまま（名前なしでも返事することがある） */
  oldSwitches: boolean;
  onChangeRole?: ChangeRole;
  /** この行をドラッグ中（元の場所は薄くして残す） */
  dragging: boolean;
  setDrag: SetDrag;
}

function AgentRow({ agent, group, oldSwitches, onChangeRole, dragging, setDrag }: AgentRowProps) {
  const activity = useAgentActivity(agent.id);
  const backend = useBackend(agent.backend);
  const backendDown = backend !== undefined && backend.status !== 'ready';
  const movable = onChangeRole !== undefined;
  const { role } = group;
  return (
    <li
      draggable={movable}
      className={cx(dragging && styles.dragging)}
      data-dragging={dragging ? '' : undefined}
      onDragStart={(event) => {
        event.dataTransfer.setData(AGENT_DRAG_TYPE, agent.id);
        event.dataTransfer.effectAllowed = 'move';
        setRowDragImage(event, styles.dragImage);
        setDrag(() => ({ agentId: agent.id, over: null }));
      }}
      onDragEnd={() => setDrag(() => null)}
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
            {role !== null && (
              <span className={styles.roleBadge} data-role-badge={role}>
                <Badge accent={group.accent}>{group.label}</Badge>
              </span>
            )}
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
