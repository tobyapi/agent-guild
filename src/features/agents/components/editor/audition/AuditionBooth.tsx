import { useId, useState } from 'react';
import { useLanguage } from '@/shared/i18n';
import type { AuditionScene } from '@/shared/types/domain';
import { Segment } from '@/shared/ui';
import { tAudition } from '../../../i18n/audition';
import { AUDITION_SCENES, auditionScript, type AuditionScript } from '../../../model/audition/script';
import type { AgentDraft } from '../../../model/draftTypes';
import { VoiceTest } from './VoiceTest';
import styles from './AuditionBooth.module.css';

/** 場面の選択肢の短い名前と、台本の見出し */
const SCENE_TEXTS = {
  greeting: { label: 'sceneGreeting', title: 'titleGreeting' },
  report: { label: 'sceneReport', title: 'titleReport' },
  critique: { label: 'sceneCritique', title: 'titleCritique' },
  recovery: { label: 'sceneRecovery', title: 'titleRecovery' },
} as const satisfies Record<AuditionScene, { label: string; title: string }>;

function directionText(direction: NonNullable<AuditionScript['direction']>): string {
  return tAudition(direction.kind === 'tone' ? 'directionTone' : 'directionPersonality', { text: direction.text });
}

function styleText(style: NonNullable<AuditionScript['style']>): string {
  if (style.more === 0) return tAudition('style', { title: style.title });
  return tAudition('styleMore', { title: style.title, count: style.more });
}

/**
 * 台本プレビューのブース: 4つの場面から1つを選ぶと、いまの入力で組み立てた見本の台詞を出す（AI は使わない）。
 * その下で、選んでいる AI に実際に話してもらえる（実声テスト）
 */
export function AuditionBooth({ draft }: { draft: AgentDraft }) {
  const language = useLanguage();
  const headingId = useId();
  const [scene, setScene] = useState<AuditionScene>('greeting');
  const script = auditionScript(draft, scene, language);
  return (
    <section className={styles.booth} aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.heading}>
        {tAudition('heading')}
      </h3>
      <div className={styles.scenes}>
        <Segment
          label={tAudition('scenesLabel')}
          value={scene}
          options={AUDITION_SCENES.map((value) => ({ value, label: tAudition(SCENE_TEXTS[value].label) }))}
          onChange={setScene}
        />
      </div>
      <figure className={styles.card}>
        <figcaption className={styles.title}>{tAudition(SCENE_TEXTS[scene].title)}</figcaption>
        {script.direction && <p className={styles.meta}>{directionText(script.direction)}</p>}
        <blockquote className={styles.line}>
          <p>{script.text}</p>
        </blockquote>
        {script.style && <p className={styles.meta}>{styleText(script.style)}</p>}
        {script.plain && <p className={styles.meta}>{tAudition('plain')}</p>}
      </figure>
      <p className={styles.meta}>{tAudition('madeByApp')}</p>
      <VoiceTest draft={draft} scene={scene} />
    </section>
  );
}
