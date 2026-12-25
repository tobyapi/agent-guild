// サイドバーのエージェントを役割の区画をまたいで移す部品（ドラッグと Alt+↑/↓）。
import type { DragEvent, KeyboardEvent } from 'react';
import { cx } from '@/shared/lib/cx';
import type { RoleName } from '@/shared/types/domain';
import { neighborRole } from './groups';
import type { RoleGroup } from './groups';

/** ドラッグ中のエージェントの ID を運ぶ型（ほかのドラッグ＝ファイルや文字は受けない） */
export const AGENT_DRAG_TYPE = 'application/x-guild-agent';

/** 役割を変える（今のチャンネルの、その人の行だけ。null は役割なし） */
export type ChangeRole = (agentId: string, role: RoleName | null) => Promise<void>;

export function hasAgent(event: DragEvent): boolean {
  return event.dataTransfer.types.includes(AGENT_DRAG_TYPE);
}

/** ドラッグ中の人（agentId）と、今その上にいる区画（区画のキー。どこの上でもなければ null） */
export interface DragState {
  agentId: string;
  over: string | null;
}
export type SetDrag = (update: (prev: DragState | null) => DragState | null) => void;

export const zoneKey = (role: RoleName | null) => role ?? 'none';

/** 落とすと役割が変わるか（同じ区分へは落とさない。ただし前のスイッチのままの「役割なし」の人は、落とすと全部オフの行になる） */
export function changesRole(group: RoleGroup, agentId: string): boolean {
  return !group.agents.some((agent) => agent.id === agentId) || group.oldSwitches.has(agentId);
}

/**
 * ドラッグ中に指の下に出す写し。行そのものを写させると、透けた行の裏（隣の行や次の区画の見出し）まで写り込み、
 * 行が二重に重なって見える（1.0.32 の実画面）。画面の外に不透明な写しを作って渡し、次の描画で片付ける
 */
export function setRowDragImage(event: DragEvent<HTMLElement>, className: string | undefined): void {
  const { dataTransfer } = event;
  const source = event.currentTarget.querySelector<HTMLElement>('[data-agent-row]');
  if (!source || typeof dataTransfer.setDragImage !== 'function') return;
  const rect = source.getBoundingClientRect();
  const ghost = source.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('data-agent-row');
  ghost.className = cx(source.className, className);
  ghost.style.inlineSize = `${rect.width}px`;
  document.body.append(ghost);
  dataTransfer.setDragImage(ghost, event.clientX - rect.left, event.clientY - rect.top);
  window.setTimeout(() => ghost.remove(), 0);
}

/** Alt+↑/↓ で隣の区画へ。動いた行は描き直されるので、同じ人の行へフォーカスを戻す */
export function moveByKey(
  event: KeyboardEvent,
  agentId: string,
  role: RoleName | null,
  onChangeRole?: ChangeRole,
): void {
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
