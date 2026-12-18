import { useEffect, useRef, useState } from 'react';
import { useBackends } from '@/features/runtime';
import { errorMessage } from '@/shared/lib/errors';
import { Button, FormAlert, Icon, notifyInfo, reportError } from '@/shared/ui';
import { cancelExpressionGeneration, generateExpressions } from '../../../expressionsStore';
import { tExpressions } from '../../../i18n/expressions';
import { painters, type Painters } from './slots';
import styles from './ExpressionsPanel.module.css';

type Generation =
  | { status: 'idle' }
  | { status: 'running'; painter: string }
  | { status: 'cancelled' }
  | { status: 'failed'; error: unknown };

/** 頼める AI がいないときの案内（いれば null） */
function unavailable({ ready, capable }: Painters): string | null {
  if (ready) return null;
  if (capable.length === 0) return tExpressions('noPainter');
  const names = capable.map((backend) => backend.label).join(tExpressions('painterSeparator'));
  return tExpressions('painterNotReady', { backends: names });
}

/** 生成を任せる: 始める・中止する。閉じたら取り消す（描き終わる前に画面を離れても、裏で入れ替えない） */
function useGeneration(agentId: string) {
  const [generation, setGeneration] = useState<Generation>({ status: 'idle' });
  const run = useRef({ alive: true, running: false, cancelling: false });
  useEffect(() => {
    const current = run.current;
    current.alive = true;
    return () => {
      current.alive = false;
      if (current.running) cancelExpressionGeneration().catch(reportError);
    };
  }, []);

  const start = async (backendId: string, painter: string) => {
    const current = run.current;
    current.running = true;
    current.cancelling = false;
    setGeneration({ status: 'running', painter });
    try {
      await generateExpressions(agentId, backendId);
      if (!current.alive) return;
      setGeneration({ status: 'idle' });
      notifyInfo(tExpressions('generated'));
    } catch (error) {
      if (current.alive) setGeneration(current.cancelling ? { status: 'cancelled' } : { status: 'failed', error });
    } finally {
      current.running = false;
    }
  };
  const cancel = async () => {
    run.current.cancelling = true;
    try {
      await cancelExpressionGeneration();
    } catch (error) {
      run.current.cancelling = false;
      reportError(error);
    }
  };
  return { generation, start, cancel };
}

/** 表情をまとめて生成: 画像を描けると申告していて、使える状態の AI に描いてもらう（最長10分） */
export function ExpressionGenerator({ agentId, hasImages }: { agentId: string; hasImages: boolean }) {
  const available = painters(useBackends());
  const { generation, start, cancel } = useGeneration(agentId);
  const blocked = unavailable(available);
  const running = generation.status === 'running';
  return (
    <div className={styles.generator}>
      <div className={styles.generatorRow}>
        <Button
          disabled={running || available.ready === null}
          onClick={() => available.ready && void start(available.ready.id, available.ready.label)}
        >
          <Icon name="sparkle" />
          {tExpressions('generate')}
        </Button>
        {running && (
          <Button variant="ghost" onClick={() => void cancel()}>
            {tExpressions('cancel')}
          </Button>
        )}
      </div>
      <p className={styles.note}>
        {blocked ?? tExpressions('generateHint', { backend: available.ready?.label ?? '' })}
      </p>
      {!blocked && hasImages && <p className={styles.note}>{tExpressions('generateReplaces')}</p>}
      <p className={styles.note} role="status">
        {generation.status === 'running' && tExpressions('generating', { backend: generation.painter })}
        {generation.status === 'cancelled' && tExpressions('cancelled')}
      </p>
      {generation.status === 'failed' && <FormAlert>{errorMessage(generation.error)}</FormAlert>}
    </div>
  );
}
