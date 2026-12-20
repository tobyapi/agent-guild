import { useId } from 'react';
import { backendStatusWord, useBackend } from '@/features/runtime';
import { errorMessage } from '@/shared/lib/errors';
import type { AuditionScene, BackendInfo } from '@/shared/types/domain';
import { Button, FormAlert, Icon } from '@/shared/ui';
import { tAudition } from '../../../i18n/audition';
import { tEditor } from '../../../i18n/editor';
import type { AgentDraft } from '../../../model/draftTypes';
import { useVoiceTest } from './useVoiceTest';
import styles from './VoiceTest.module.css';

/** 試せない理由（試せるなら null）: AI を選んでいない・選んだ AI がいま使えない */
function blocker(backendId: string, backend: BackendInfo | undefined): string | null {
  if (backendId === '') return tAudition('testNoBackend', { tab: tEditor('tabBrain') });
  const status = backend?.status ?? 'unavailable';
  if (status === 'ready') return null;
  return tAudition('testUnready', {
    backend: backend?.label ?? backendId,
    status: backendStatusWord(status, backend?.setup),
  });
}

/** 実声テスト: 選んでいる AI に、いまの人格のまま場面の一言を言ってもらう（保存しない） */
export function VoiceTest({ draft, scene }: { draft: AgentDraft; scene: AuditionScene }) {
  const backend = useBackend(draft.backend);
  const test = useVoiceTest(draft, scene);
  const noteId = useId();
  const blocked = blocker(draft.backend, backend);
  const label = backend?.label ?? draft.backend;
  return (
    <div className={styles.voice}>
      <Button
        size="sm"
        className={styles.button}
        disabled={blocked !== null || test.busy}
        aria-describedby={noteId}
        onClick={test.start}
      >
        <Icon name="mic" />
        {test.busy ? tAudition('testing') : tAudition('test')}
      </Button>
      <div id={noteId} className={styles.note}>
        <p>{blocked ?? tAudition('testHint')}</p>
        <p role="status">{test.busy ? tAudition('testBusy', { backend: label }) : ''}</p>
      </div>
      {test.result?.status === 'done' && (
        <figure className={styles.answer}>
          <figcaption className={styles.caption}>{tAudition('testAnswer', { backend: label })}</figcaption>
          <blockquote className={styles.bubble}>
            <p>{test.result.text}</p>
          </blockquote>
        </figure>
      )}
      {test.result?.status === 'failed' && <FormAlert>{errorMessage(test.result.error)}</FormAlert>}
    </div>
  );
}
