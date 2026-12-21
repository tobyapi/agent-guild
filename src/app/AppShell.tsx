import { AgentEditorDialog } from '@/features/agents';
import {
  ChannelDialog,
  ChannelHeader,
  MemberPanel,
  openChannelCreator,
  useActiveChannel,
  useChannels,
  useMemberPanelOpen,
} from '@/features/channels';
import { ChatView, ChoiceQueueButton } from '@/features/chat';
import { MemoryLedgerDialog } from '@/features/memory';
import { RuntimeBanner } from '@/features/runtime';
import { openSettings, SettingsDialog, SetupDialog } from '@/features/settings';
import { Button, EmptyState, Icon } from '@/shared/ui';
import { t } from './i18n';
import { Sidebar } from './Sidebar';
import { useUpdateNotice } from './useUpdateNotice';
import styles from './AppShell.module.css';
import { ChannelMascot } from './ChannelMascot';
import { AppearanceBackdrop } from './AppearanceBackdrop';
import { ChannelQuotaLine, useQuotaPolling } from './ChannelQuotaLine';

/** 一覧を再描画せず、裏に回った窓のマスコットと作業灯だけをその場で止める。 */
function watchMotion(shell: HTMLDivElement) {
  const sync = () => {
    if (document.visibilityState === 'visible' && document.hasFocus()) {
      shell.style.removeProperty('--mascot-play-state');
      shell.style.removeProperty('--animation-lamp');
    } else {
      const lamp = getComputedStyle(document.documentElement).getPropertyValue('--animation-lamp');
      shell.style.setProperty('--mascot-play-state', 'paused');
      shell.style.setProperty('--animation-lamp', `${lamp} paused`);
    }
  };
  sync();
  window.addEventListener('focus', sync);
  window.addEventListener('blur', sync);
  document.addEventListener('visibilitychange', sync);
  return () => {
    window.removeEventListener('focus', sync);
    window.removeEventListener('blur', sync);
    document.removeEventListener('visibilitychange', sync);
  };
}

/** 骨組み: ［ランナーの帯］の下に サイドバー | チャンネル | メンバー の3列（docs/ui-design.md §5.1） */
export function AppShell() {
  const channel = useActiveChannel();
  const membersOpen = useMemberPanelOpen();
  useUpdateNotice();
  useQuotaPolling();
  return (
    <div className={styles.shell} ref={watchMotion}>
      <AppearanceBackdrop />
      <RuntimeBanner />
      <div className={styles.columns} data-members={channel && membersOpen ? '' : undefined}>
        <Sidebar />
        <main className={styles.main}>
          {channel ? (
            <>
              <ChannelHeader channel={channel} extraActions={<ChoiceQueueButton />} />
              <ChatView channel={channel} timelineBackdrop={<ChannelMascot channel={channel} />} />
              <ChannelQuotaLine channel={channel} />
            </>
          ) : (
            <NoChannel />
          )}
        </main>
        {channel && membersOpen && <MemberPanel channel={channel} />}
      </div>
      <Dialogs />
    </div>
  );
}

function NoChannel() {
  return (
    <div className={styles.empty}>
      <EmptyState
        title={t('noChannelTitle')}
        action={
          <Button variant="primary" onClick={openChannelCreator}>
            <Icon name="plus" />
            {t('createChannel')}
          </Button>
        }
      >
        {t('noChannelBody')}
      </EmptyState>
    </div>
  );
}

/** エージェント編集のスキルから、ライブラリが未設定のときに設定の「スキルのフォルダ」へ案内する */
const openSkillLibrarySettings = () => openSettings('skillLibrary');

/** ダイアログ類（エージェント編集の自発活動の投稿先と、記憶の手帳の範囲には、チャンネルの一覧を渡す） */
function Dialogs() {
  const channels = useChannels();
  return (
    <>
      <AgentEditorDialog
        channels={channels}
        onOpenSkillLibrarySettings={openSkillLibrarySettings}
        onOpenConnection={(id) => openSettings('connections', id)}
      />
      <MemoryLedgerDialog channels={channels} />
      <ChannelDialog />
      <SettingsDialog />
      <SetupDialog />
    </>
  );
}
