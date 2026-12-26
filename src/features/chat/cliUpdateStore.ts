// CLI の更新ボタンの状態。更新は1つずつなので、動いている間はほかの発言のボタンも押せない。
// 完了の印はチャットに残るお知らせ（ボタンの発言への返信）なので、ここには持たない。
import { create } from 'zustand';
import { errorMessage } from '@/shared/lib/errors';
import type { CliUpdateReport } from '@/shared/types/domain';
import { chatApi } from './api';

interface CliUpdateState {
  /** 更新中のボタンの発言 */
  running: string | null;
  /** 発言ごとの、最後に押した結果 */
  reports: Record<string, CliUpdateReport>;
}

export const useCliUpdateStore = create<CliUpdateState>()(() => ({ running: null, reports: {} }));

export interface CliUpdateRequest {
  channelId: string;
  messageId: string;
  backendId: string;
}

/** 人間がボタンを押したときだけ呼ぶ。更新中なら何もしない */
export async function startCliUpdate({ channelId, messageId, backendId }: CliUpdateRequest): Promise<void> {
  if (useCliUpdateStore.getState().running !== null) return;
  useCliUpdateStore.setState({ running: messageId });
  let report: CliUpdateReport;
  try {
    report = await chatApi.updateCli(channelId, messageId, backendId);
  } catch (error) {
    report = { status: 'failed', message: errorMessage(error) };
  }
  useCliUpdateStore.setState(({ reports }) => ({ running: null, reports: { ...reports, [messageId]: report } }));
}
