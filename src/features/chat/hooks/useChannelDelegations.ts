import { useEffect, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { Delegation } from '@/shared/types/domain';
import { loadDelegations, useDelegationStore } from '../delegationStore';
import { taskLinkIndex } from '../model/delegations';
import type { TaskLink } from '../model/delegations';

/** チャンネルの割り振り。開いたときに読み、id → 割り振り と 結果・まとめの発言 → カードへ戻る導線 を返す */
export function useChannelDelegations(channelId: string): {
  byId: Record<string, Delegation>;
  links: Map<string, TaskLink>;
} {
  const delegations = useDelegationStore(
    useShallow((state) => Object.values(state.byId).filter((delegation) => delegation.channelId === channelId)),
  );
  useEffect(() => {
    void loadDelegations(channelId);
  }, [channelId]);
  return useMemo(
    () => ({
      byId: Object.fromEntries(delegations.map((delegation) => [delegation.id, delegation])),
      links: taskLinkIndex(delegations),
    }),
    [delegations],
  );
}
