// サイドバーのまとまりの開閉の保持。保存先は localStorage（使えない環境では保存せずにこの起動のあいだだけ効く）。
import { create } from 'zustand';
import { parseSidebarGroups, serializeSidebarGroups, SIDEBAR_GROUPS_STORAGE_KEY } from './sidebarGroups';
import type { SidebarGroups } from './sidebarGroups';

const useSidebarGroupsStore = create<SidebarGroups>()(() => parseSidebarGroups(readStored()));

function readStored(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function useSidebarGroups(): SidebarGroups {
  return useSidebarGroupsStore();
}

export function toggleSidebarGroup(name: keyof SidebarGroups): void {
  const { channels, members } = useSidebarGroupsStore.getState();
  const groups = { channels, members, [name]: !useSidebarGroupsStore.getState()[name] };
  useSidebarGroupsStore.setState(groups);
  try {
    localStorage.setItem(SIDEBAR_GROUPS_STORAGE_KEY, serializeSidebarGroups(groups));
  } catch {
    // 保存できなくても、この起動のあいだは効いている
  }
}
