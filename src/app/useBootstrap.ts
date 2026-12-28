// 起動処理: 先に全イベントを購読 → get_boot_status → ok なら get_snapshot、recovery なら復旧画面。
// イベントは各 feature のストアへ配線する（state-changed → スナップショット再取得、ほかはそれぞれのストアへ）。
import { useCallback, useEffect, useState } from 'react';
import { applyAgentsSnapshot, getAllAgents, reloadExpressionsIfLoaded } from '@/features/agents';
import { applyChannelsSnapshot } from '@/features/channels';
import { receiveDelegation, receiveMessage, receiveMessageUpdate, receiveOperationApproval } from '@/features/chat';
import { applyFramesSnapshot } from '@/features/frames';
import { applyGuildSnapshot } from '@/features/guild';
import { receiveMemoryChanged } from '@/features/memory';
import { applyProfileSnapshot, currentProfile } from '@/features/profile';
import { applyRuntimeSnapshot, currentActivityRevision, loadExpressiveness, setActivity } from '@/features/runtime';
import { openSetup } from '@/features/settings';
import { reloadSkillLibraryIfLoaded, reloadSkillsIfLoaded } from '@/features/skills';
import { playMessageSound } from '@/features/sounds';
import { invoke } from '@/shared/api';
import { applyBootLanguage } from '@/shared/i18n';
import { errorMessage } from '@/shared/lib/errors';
import { reportError } from '@/shared/ui';
import type { BootStatus, Message, Snapshot } from '@/shared/types/domain';
import { subscribeBackendEvents } from './backendEvents';
import { createSnapshotSync } from './snapshotSync';
import { noteSpeech } from './spotlightSpeech';

export type BootState =
  | { phase: 'loading' }
  | { phase: 'ready' }
  | { phase: 'recovery'; boot: BootStatus }
  | { phase: 'failed'; message: string };

function applySnapshot(snapshot: Snapshot, activityRevision: number): void {
  applyGuildSnapshot(snapshot.guild);
  applyProfileSnapshot(snapshot.me);
  applyFramesSnapshot(snapshot.frames);
  applyAgentsSnapshot(snapshot.agents, snapshot.templates, snapshot.retiredRoleTexts);
  applyRuntimeSnapshot(snapshot, activityRevision);
  applyChannelsSnapshot(snapshot.channels);
}

/**
 * message-created: 会話に足し、設定に合えば通知の音を鳴らす（ライブで届いた発言だけがここを通る）。
 * 発言したエージェントが分かれば、その固有の音色（決めていなければ ID から決まる音色）で鳴らせるように渡す。
 * 発言の気分は、マスコットのスポットライトの「完了の余韻」の表情に使う。
 */
function receiveLiveMessage(message: Message): void {
  receiveMessage(message);
  noteSpeech(message);
  const author = getAllAgents().find((agent) => agent.id === message.authorId);
  const speaker = author && { seed: author.id, motif: author.persona.motif };
  playMessageSound(message, currentProfile().name, speaker);
}

export function useBootstrap() {
  const [state, setState] = useState<BootState>({ phase: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const sync = createSnapshotSync({
      fetch: () => invoke('get_snapshot'),
      mark: currentActivityRevision,
      apply: applySnapshot,
    });
    const events = subscribeBackendEvents({
      'message-created': receiveLiveMessage,
      'message-updated': receiveMessageUpdate,
      'activity-changed': setActivity,
      'state-changed': () => void sync.refresh().catch(reportError),
      'skills-changed': ({ agentId }) => reloadSkillsIfLoaded(agentId),
      'skill-library-changed': reloadSkillLibraryIfLoaded,
      'delegation-changed': receiveDelegation,
      'operation-approval-changed': receiveOperationApproval,
      'memory-changed': receiveMemoryChanged,
      'expressions-changed': ({ agentId }) => reloadExpressionsIfLoaded(agentId),
    });
    const start = async (): Promise<BootState> => {
      await events.ready;
      const boot = await invoke('get_boot_status');
      applyBootLanguage(boot.language, boot.needsSetup);
      if (boot.state === 'recovery') return { phase: 'recovery', boot };
      await sync.refresh();
      // 表現の豊かさは画面の動きと音に効くだけなので、読めなくても起動は続ける
      loadExpressiveness().catch(reportError);
      // 初回起動なら、本体の上に初期設定のダイアログを出す
      if (boot.needsSetup) openSetup();
      return { phase: 'ready' };
    };
    start()
      .catch((error: unknown): BootState => ({ phase: 'failed', message: errorMessage(error) }))
      .then((next) => {
        if (active) setState(next);
      }, reportError);
    return () => {
      active = false;
      events.dispose();
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ phase: 'loading' });
    setAttempt((count) => count + 1);
  }, []);

  return { state, retry };
}
