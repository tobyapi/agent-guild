// チャットの下端の残量の一行。チャンネルのメンバーのエージェントが使う AI だけを対象にし、押すと設定の一覧へ。
import { useActiveAgents } from '@/features/agents';
import { QuotaLine, useQuotaRefresh, useRuntimeStatus } from '@/features/runtime';
import { openSettings } from '@/features/settings';
import type { Channel } from '@/shared/types/domain';

export function ChannelQuotaLine({ channel }: { channel: Channel }) {
  const agents = useActiveAgents();
  const backendIds = agents.filter((agent) => channel.memberIds.includes(agent.id)).map((agent) => agent.backend);
  return <QuotaLine backendIds={backendIds} onOpen={() => openSettings('usage')} />;
}

/** 利用枠の読み直し（実行環境の準備ができている間だけ。15分ごとと画面に戻ったとき） */
export function useQuotaPolling(): void {
  useQuotaRefresh(useRuntimeStatus().state === 'ready');
}
