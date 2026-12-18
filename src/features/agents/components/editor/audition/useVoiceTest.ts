// 実声テスト: 編集中の人格のまま、選んでいる AI に場面の一言を言ってもらう（保存しない。最長2分）。
// 答えが届く前に場面や入力が変わった・ダイアログを閉じたときは、その答えを捨てる（古い人格の声を見せない）
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBackends } from '@/features/runtime';
import type { AuditionScene } from '@/shared/types/domain';
import { agentsApi } from '../../../api';
import type { AgentDraft } from '../../../model/draftTypes';
import { draftToInput } from '../../../model/validation';

export type VoiceTestResult = { status: 'done'; text: string } | { status: 'failed'; error: unknown };

interface Run {
  /** 何を試したか（場面と、アバターを除いた入力） */
  key: string;
  result: VoiceTestResult | null;
}

export interface VoiceTest {
  /** 問い合わせ中（答えが届くまで、次のテストは始めない） */
  busy: boolean;
  /** いまの場面と入力での結果（入力を変えたら消える） */
  result: VoiceTestResult | null;
  start: () => void;
}

export function useVoiceTest(draft: AgentDraft, scene: AuditionScene): VoiceTest {
  const backends = useBackends();
  const input = useMemo(() => draftToInput(draft, backends), [draft, backends]);
  // アバターは声に関わらず、画像だと大きいので比べない
  const key = useMemo(() => JSON.stringify([scene, { ...input, avatar: '' }]), [scene, input]);
  const [run, setRun] = useState<Run | null>(null);
  const latestKey = useRef(key);
  const alive = useRef(true);
  useEffect(() => {
    latestKey.current = key;
  }, [key]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const busy = run !== null && run.result === null;
  const start = () => {
    if (busy) return;
    const started = key;
    const settle = (result: VoiceTestResult) => {
      if (!alive.current) return;
      setRun(latestKey.current === started ? { key: started, result } : null);
    };
    setRun({ key: started, result: null });
    agentsApi.testVoice(input, scene).then(
      (text) => settle({ status: 'done', text }),
      (error: unknown) => settle({ status: 'failed', error }),
    );
  };
  return { busy, result: run?.key === key ? run.result : null, start };
}
