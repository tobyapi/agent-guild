import { roleNameIn, templateOfRole } from '@/shared/lib/channelRoles';
import { Badge } from '@/shared/ui';
import type { Agent, Channel, RoleName } from '@/shared/types/domain';
import { useTemplates } from '../hooks/useAgents';
import styles from './RoleBadge.module.css';

/** 役割の塗りの札。言葉と色はサイドバーの区画の見出しと同じ役割表のもの（役割なしは何も出さない） */
export function RoleBadge({ role }: { role: RoleName | null }) {
  const templates = useTemplates();
  if (role === null) return null;
  const template = templateOfRole(templates, role);
  return (
    <span className={styles.badge} data-role-badge={role}>
      <Badge accent={template?.accent ?? null}>{template?.label ?? role}</Badge>
    </span>
  );
}

/** そのチャンネルでの、その人の役割の札（行のない人だけ先頭タグからの既定） */
export function ChannelRoleBadge({ channel, agent }: { channel: Pick<Channel, 'roles'>; agent: Agent }) {
  return <RoleBadge role={roleNameIn(channel, agent, useTemplates())} />;
}
