import { AgentEditorDialog } from '@/features/agents';
import {
  ChannelDialog,
  ChannelHeader,
  openChannelCreator,
  PrivateSearchAction,
  useActiveChannel,
  useChannels,
} from '@/features/channels';
import { ChatView, ChoiceQueueButton } from '@/features/chat';
import { MemoryLedgerDialog } from '@/features/memory';
import { RuntimeBanner } from '@/features/runtime';
import { openSettings, SettingsDialog, SetupDialog } from '@/features/settings';
import { Button, EmptyState, Icon } from '@/shared/ui';
import type { Agent } from '@/shared/types/domain';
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

/** 骨組み: ［ランナーの帯］の下に サイドバー | チャンネル の2列（docs/ui-design.md §5.1） */
export function AppShell() {
  const channel = useActiveChannel();
  useUpdateNotice();
  useQuotaPolling();
  return (
    <div className={styles.shell} ref={watchMotion}>
      <AppearanceBackdrop />
      <RuntimeBanner />
      <div className={styles.columns}>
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

/** 編集画面の足元に、開いているチャンネルでの「Google で自分だけ検索」（Gemini・macOS の窓だけ）を足す */
const privateSearchAction = (agent: Agent) => <PrivateSearchAction agent={agent} />;

/** ダイアログ類（エージェント編集の自発活動の投稿先と、記憶の手帳の範囲には、チャンネルの一覧を渡す。複製の役割は今のチャンネルから） */
function Dialogs() {
  const channels = useChannels();
  const activeChannel = useActiveChannel();
  return (
    <>
      <AgentEditorDialog
        channels={channels}
        activeChannel={activeChannel}
        onOpenSkillLibrarySettings={openSkillLibrarySettings}
        onOpenConnection={(id) => openSettings('connections', id)}
        extraActions={privateSearchAction}
      />
      <MemoryLedgerDialog channels={channels} />
      <ChannelDialog />
      <SettingsDialog />
      <SetupDialog />
    </>
  );
}
