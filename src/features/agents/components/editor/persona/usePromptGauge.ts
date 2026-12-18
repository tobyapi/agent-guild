import { useEffect, useMemo, useRef, useState } from 'react';
import { useBackends } from '@/features/runtime';
import type { PromptGauge } from '@/shared/types/domain';
import { agentsApi } from '../../../api';
import type { AgentDraft } from '../../../model/draft';
import { GAUGE_DELAY_MS, gaugeKey } from '../../../model/promptGauge';
import { draftToInput } from '../../../model/validation';

export interface PromptGaugeState {
  /** 最後に量れた結果（量り直しているあいだも、前の結果を見せておく）。量れなかったら null */
  gauge: PromptGauge | null;
  /** いまの入力をまだ量れていない（入力が止まるのを待っているか、量っている途中） */
  pending: boolean;
  /** いまの入力を量れなかった */
  failed: boolean;
}

interface Measured {
  /** どの入力を量った結果か */
  key: string;
  gauge: PromptGauge | null;
}

/**
 * 編集中の設定でのプロンプトの容量を量る（保存しない）。入力が止まってから少し待って量り、
 * プロンプトに関わる入力が変わらないかぎり量り直さない。古い入力への返事は捨てる。
 * 量れなくても通知は出さず、failed で返す（画面の注記だけで知らせる）
 */
export function usePromptGauge(draft: AgentDraft, agentId: string | null): PromptGaugeState {
  const backends = useBackends();
  const input = useMemo(() => draftToInput(draft, backends), [draft, backends]);
  const key = gaugeKey(input, agentId);
  const [measured, setMeasured] = useState<Measured | null>(null);
  // 待っているあいだに変わった見た目（鍵に入れないアバターなど）も、送るときの値にする
  const latest = useRef(input);
  useEffect(() => {
    latest.current = input;
  }, [input]);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      agentsApi.measurePrompt(latest.current, agentId).then(
        (gauge) => {
          if (current) setMeasured({ key, gauge });
        },
        () => {
          if (current) setMeasured({ key, gauge: null });
        },
      );
    }, GAUGE_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [key, agentId]);

  const settled = measured?.key === key;
  return { gauge: measured?.gauge ?? null, pending: !settled, failed: settled && measured.gauge === null };
}
