import { useId } from 'react';
import { Button, ConfirmDialog, FormAlert, TextField } from '@/shared/ui';
import type { MemoryCard } from '@/shared/types/domain';
import { useForgetTopic } from '../hooks/useForgetTopic';
import { t } from '../i18n';
import type { LedgerTarget } from '../store';
import styles from './Ledger.module.css';

export interface ForgetTopicProps {
  target: LedgerTarget;
  cards: readonly MemoryCard[];
}

/** 「この話題の記憶をまとめて忘れる」の区画（刻印・エピソード・氷室から、語を含むものを消す。黒板は消さない） */
export function ForgetTopic({ target, cards }: ForgetTopicProps) {
  const headingId = useId();
  const forget = useForgetTopic(target.agentId, cards);
  const { matches, word } = forget;
  const preview =
    matches === null ? undefined : matches === 0 ? t('forgetPreviewNone') : t('forgetPreview', { count: matches });
  return (
    <section className={styles.forget} aria-labelledby={headingId}>
      <h3 id={headingId} className={styles.heading}>
        {t('forgetTitle')}
      </h3>
      <p className={styles.note}>{t('forgetNote')}</p>
      <form className={styles.forgetForm} onSubmit={forget.onSubmit} noValidate aria-labelledby={headingId}>
        {forget.formError && <FormAlert>{forget.formError}</FormAlert>}
        <div id={forget.fieldId}>
          <TextField
            label={t('topicLabel')}
            value={forget.topic}
            onChange={forget.setTopic}
            onBlur={forget.onBlur}
            error={forget.error}
            hint={preview}
            autoComplete="off"
          />
        </div>
        <Button type="submit" variant="danger" className={styles.forgetSubmit}>
          {t('forgetSubmit')}
        </Button>
      </form>
      {forget.confirming && (
        <ConfirmDialog
          title={t('forgetConfirmTitle', { topic: word })}
          message={
            matches
              ? t('forgetConfirmMessage', { name: target.name, topic: word, count: matches })
              : t('forgetConfirmNone', { topic: word })
          }
          confirmLabel={t('forgetConfirm')}
          danger
          busy={forget.forgetting}
          onConfirm={forget.confirm}
          onCancel={forget.cancel}
        />
      )}
    </section>
  );
}
