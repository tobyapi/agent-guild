import { useId } from 'react';
import { Button } from '@/shared/ui';
import { motifTimbreLabel, t } from '../i18n';
import { MOTIF_TIMBRES } from '../model/motif';
import type { MotifTimbre } from '../model/motif';
import { previewMotif } from '../store';
import styles from './SoundSection.module.css';

/** 例として鳴らす2音（C5 → E5） */
const EXAMPLE_NOTES: [number, number] = [12, 16];

function playExample(timbre: MotifTimbre): void {
  previewMotif({ seed: timbre, motif: { timbre, notes: EXAMPLE_NOTES } });
}

/** 音色の例: 4つの音色を同じ2音で聞き比べる（設定に関係なく、いまの音量で鳴らす） */
export function MotifExamples() {
  const labelId = useId();
  return (
    <div className={styles.examples} role="group" aria-labelledby={labelId}>
      <span id={labelId} className={styles.examplesLabel}>
        {t('motifExamples')}
      </span>
      <div className={styles.exampleButtons}>
        {MOTIF_TIMBRES.map((timbre) => (
          <Button key={timbre} size="sm" onClick={() => playExample(timbre)}>
            {motifTimbreLabel(timbre)}
          </Button>
        ))}
      </div>
    </div>
  );
}
