import { useEffect, useMemo, useRef, useState } from 'react';
import { AccentMark, HUMAN_ACCENT, openAgentEditor, useActiveAgents, useTemplates } from '@/features/agents';
import { useProfile } from '@/features/profile';
import { BackendTag, useAgentActivity, useBackend } from '@/features/runtime';
import { MemberAvatar } from '@/features/frames';
import { openMemoryLedger } from '@/features/memory';
import { Button, Icon, IconButton, reportError, SideSection } from '@/shared/ui';
import type { Agent, Channel } from '@/shared/types/domain';
import { memberGroups } from '../model/channels';
import { MEMBER_PANEL_ID } from '../model/ids';
import { removeChannelMember } from '../store';
import { AddMembersDialog } from './AddMembersDialog';
import { t } from '../i18n';
import { channelsApi } from '../api';
import styles from './MemberPanel.module.css';

/** 右のメンバーパネル: あなた・先頭のタグごとのエージェント・メンバーの追加 */
export function MemberPanel({ channel }: { channel: Channel }) {
  const agents = useActiveAgents();
  const templates = useTemplates();
  const me = useProfile();
  const groups = useMemo(() => memberGroups(channel, agents, templates), [channel, agents, templates]);
  const [adding, setAdding] = useState(false);
  const total = 1 + groups.reduce((sum, group) => sum + group.agents.length, 0);
  return (
    <aside id={MEMBER_PANEL_ID} className={styles.panel} aria-label={t('memberPanel')}>
      <div className={styles.head}>
        <h2 className={styles.title}>{t('members')}</h2>
        <span className={styles.count}>{total}</span>
      </div>
      <div className={styles.scroll}>
        <SideSection title={t('you')} mark={<AccentMark accent={HUMAN_ACCENT} human />}>
          <li className={styles.row} aria-label={`${me.name} (${t('you')})`} title={`${me.name} (${t('you')})`}>
            <MemberAvatar avatar={me.avatar} name={me.name} color={me.color} frame={me.frame} size="row" human />
            <div className={styles.text}>
              <span className={styles.name}>
                {me.name}
                <span className={styles.you}>{t('you')}</span>
              </span>
            </div>
          </li>
        </SideSection>
        {groups.map(({ key, label, accent, agents: members }) => (
          <SideSection key={key ?? ''} title={label} mark={<AccentMark accent={accent} />} count={members.length}>
            {members.map((agent) => (
              <MemberRow key={agent.id} agent={agent} channelId={channel.id} />
            ))}
          </SideSection>
        ))}
        {total === 1 && (
          <p className={styles.alone}>
            <b>{t('aloneTitle')}</b>
            {t('aloneText')}
          </p>
        )}
      </div>
      <div className={styles.foot}>
        <Button variant="ghost" className={styles.add} onClick={() => setAdding(true)}>
          <Icon name="plus" />
          {t('addMembers')}
        </Button>
        <IconButton className={styles.compactAdd} label={t('addMembers')} onClick={() => setAdding(true)}>
          <Icon name="plus" />
        </IconButton>
      </div>
      {adding && <AddMembersDialog channel={channel} onClose={() => setAdding(false)} />}
    </aside>
  );
}

function PrivateSearchButton({ agentId, channelId }: { agentId: string; channelId: string }) {
  const opened = useRef(false);
  useEffect(
    () => () => {
      if (opened.current) void channelsApi.privateSearchPanel(agentId, channelId, false).catch(reportError);
    },
    [agentId, channelId],
  );
  return (
    <IconButton
      className={styles.privateSearch}
      label={t('privateSearch')}
      onClick={() => {
        opened.current = true;
        void channelsApi.privateSearchPanel(agentId, channelId, true).catch(reportError);
      }}
    >
      <Icon name="eye" />
    </IconButton>
  );
}

function MemberRow({ agent, channelId }: { agent: Agent; channelId: string }) {
  const activity = useAgentActivity(agent.id);
  const backend = useBackend(agent.backend);
  const avatar = (
    <MemberAvatar
      avatar={agent.avatar}
      name={agent.name}
      color={agent.color}
      frame={agent.frame}
      size="row"
      busy={activity !== undefined}
    />
  );
  return (
    <li className={styles.row} title={activity?.detail}>
      <span className={styles.fullAvatar}>{avatar}</span>
      <button
        type="button"
        className={styles.compactAvatar}
        aria-label={t('editAgent', { name: agent.name })}
        title={[agent.name, activity?.detail].filter(Boolean).join(' / ')}
        onClick={() => openAgentEditor(agent.id)}
      >
        {avatar}
      </button>
      <div className={styles.text}>
        <span className={styles.name}>{agent.name}</span>
        <span className={styles.sub}>
          {backend && backend.status !== 'ready' && <BackendTag backendId={agent.backend} />}
          {agent.role && <span className={styles.role}>{agent.role}</span>}
        </span>
      </div>
      {backend?.id === 'gemini' && /Macintosh/.test(navigator.userAgent) && '__TAURI_INTERNALS__' in window && (
        <PrivateSearchButton key={channelId} agentId={agent.id} channelId={channelId} />
      )}
      <div className={styles.rowActions}>
        <IconButton
          label={t('openMemory', { name: agent.name })}
          aria-haspopup="dialog"
          onClick={() => openMemoryLedger({ agentId: agent.id, name: agent.name })}
        >
          <Icon name="book" />
        </IconButton>
        <IconButton label={t('editAgent', { name: agent.name })} onClick={() => openAgentEditor(agent.id)}>
          <Icon name="edit" />
        </IconButton>
        <IconButton
          label={t('removeMember', { name: agent.name })}
          onClick={() => void removeChannelMember(channelId, agent.id).catch(reportError)}
        >
          <Icon name="close" />
        </IconButton>
      </div>
    </li>
  );
}
