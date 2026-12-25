import { useBackend } from '@/features/runtime';
import { Button, Icon, reportError } from '@/shared/ui';
import type { Agent } from '@/shared/types/domain';
import { useActiveChannelId } from '../hooks/useChannels';
import { useChannelsStore } from '../store';
import { channelsApi } from '../api';
import { t } from '../i18n';

/** 開いている「自分だけ検索」のシート（同時に1つ）。チャンネルを切り替えたら閉じる */
let openSheet: { agentId: string; channelId: string } | null = null;
let unsubscribe: (() => void) | null = null;

function closeOnSwitch(): void {
  unsubscribe ??= useChannelsStore.subscribe((state) => {
    if (!openSheet || openSheet.channelId === state.activeId) return;
    const { agentId, channelId } = openSheet;
    openSheet = null;
    void channelsApi.privateSearchPanel(agentId, channelId, false).catch(reportError);
  });
}

function openPrivateSearch(agentId: string, channelId: string): void {
  openSheet = { agentId, channelId };
  closeOnSwitch();
  void channelsApi.privateSearchPanel(agentId, channelId, true).catch(reportError);
}

/** 「Google で自分だけ検索」を出せる窓か（macOS のデスクトップ窓だけ。ほかではバックエンドが Unavailable を返す） */
function canSearchPrivately(): boolean {
  return /Macintosh/.test(navigator.userAgent) && '__TAURI_INTERNALS__' in window;
}

/**
 * エージェント編集画面の足元に出す「Google で自分だけ検索」（Gemini のエージェントだけ）。
 * 開いているチャンネルの文脈で、そのエージェントのシートを開く（中身は IPC を通らない）
 */
export function PrivateSearchAction({ agent }: { agent: Agent }) {
  const backend = useBackend(agent.backend);
  const channelId = useActiveChannelId();
  if (backend?.id !== 'gemini' || channelId === null || !canSearchPrivately()) return null;
  return (
    <Button variant="ghost" onClick={() => openPrivateSearch(agent.id, channelId)}>
      <Icon name="eye" />
      {t('privateSearch')}
    </Button>
  );
}
