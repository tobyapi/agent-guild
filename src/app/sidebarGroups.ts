// 左のサイドバーの「チャンネル」「メンバー」を開いているか。この端末の好みなので、DB ではなく localStorage に置く。
// 値がない・読めない・知らない値のときは両方とも開く

export const SIDEBAR_GROUPS_STORAGE_KEY = 'agent-guild.sidebar.groups';

export interface SidebarGroups {
  channels: boolean;
  members: boolean;
}

export function parseSidebarGroups(stored: string | null): SidebarGroups {
  const raw = parseObject(stored);
  return { channels: raw.channels !== false, members: raw.members !== false };
}

export function serializeSidebarGroups(groups: SidebarGroups): string {
  return JSON.stringify(groups);
}

function parseObject(stored: string | null): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(stored ?? '{}');
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
