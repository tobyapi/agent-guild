import { AgentSections } from '@/features/agents';
import { ChannelList, setChannelRole, useActiveChannel } from '@/features/channels';
import { useGuildCrest, useGuildName } from '@/features/guild';
import { ProfileCard } from '@/features/profile';
import { useAnyoneWorking } from '@/features/runtime';
import { openSettings } from '@/features/settings';
import { UpdateButton } from '@/features/update';
import type { RoleName } from '@/shared/types/domain';
import { Crest, reportError, SideGroup } from '@/shared/ui';
import { t } from './i18n';
import { toggleSidebarGroup, useSidebarGroups } from './sidebarGroupsStore';
import styles from './Sidebar.module.css';

/** 役割を変える。失敗は知らせるだけ（区分は保存された行のまま） */
async function changeRole(channelId: string, agentId: string, role: RoleName | null): Promise<void> {
  try {
    await setChannelRole(channelId, agentId, role);
  } catch (error) {
    reportError(error);
  }
}

/** 左のサイドバー: 紋の行・チャンネルとメンバー（今のチャンネルでの役割ごと）の開閉できるまとまり・自分のプロフィール */
export function Sidebar() {
  const channel = useActiveChannel();
  const working = useAnyoneWorking();
  const crest = useGuildCrest();
  const name = useGuildName();
  const open = useSidebarGroups();
  return (
    <aside className={styles.sidebar} aria-label={t('sidebar')}>
      <div className={styles.brand}>
        <Crest lit={working} shape={crest.shape} color={crest.color} />
        <span className={styles.name} title={name}>
          {name}
        </span>
      </div>
      <nav className={styles.scroll} aria-label={t('navigation')}>
        <ChannelList open={open.channels} onToggle={() => toggleSidebarGroup('channels')} />
        <SideGroup
          title={t('members')}
          open={open.members}
          onToggle={() => toggleSidebarGroup('members')}
          activity={working ? 'running' : null}
        >
          <AgentSections
            channel={channel}
            onChangeRole={channel ? (agentId, role) => changeRole(channel.id, agentId, role) : undefined}
          />
        </SideGroup>
      </nav>
      <div className={styles.footer}>
        <ProfileCard onOpenSettings={() => openSettings()} />
        <UpdateButton />
      </div>
    </aside>
  );
}
