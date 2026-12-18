import { Button, FormAlert } from '@/shared/ui';
import type { MemoryCard } from '@/shared/types/domain';
import { useCardForm } from '../hooks/useCardForm';
import { focusKey } from '../hooks/useFocusReturn';
import { t } from '../i18n';
import { tBoard } from '../i18n/board';
import { DEFAULT_IMPORTANCE } from '../model/limits';
import { addMemory, updateMemory } from '../store';
import { BodyField } from './BodyField';
import styles from './Board.module.css';

/**
 * 黒板に書き足す欄（あなたが書いた行は持ち主を持たない）。書けたら空に戻し、続けて書けるよう入力欄にフォーカスを置く。
 * 黒板は薄れないので、忘れる速さと重要度は既定のまま送る
 */
export function BoardComposer({ channelId }: { channelId: string }) {
  const form = useCardForm({
    initial: { body: '' },
    save: (draft) =>
      addMemory({
        agentId: null,
        channelId,
        kind: 'board',
        class: 'note',
        importance: DEFAULT_IMPORTANCE,
        body: draft.body,
      }),
    again: true,
  });
  return (
    <form className={styles.form} onSubmit={form.onSubmit} noValidate aria-label={tBoard('addLabel')}>
      {form.formError && <FormAlert>{form.formError}</FormAlert>}
      <BodyField
        form={form}
        label={tBoard('addLabel')}
        placeholder={tBoard('addPlaceholder')}
        focusName={focusKey.boardAdd}
      />
      <div className={styles.formActions}>
        <Button type="submit" variant="primary" disabled={form.saving}>
          {form.saving ? t('saving') : tBoard('addSubmit')}
        </Button>
      </div>
    </form>
  );
}

/** 黒板の行をその場で直す（黒板は本文だけを直せる） */
export function BoardEditForm({ line, onDone }: { line: MemoryCard; onDone: () => void }) {
  const form = useCardForm({
    initial: { body: line.body },
    save: (draft) => updateMemory(line.id, { body: draft.body }),
    onSaved: onDone,
  });
  return (
    <form className={styles.form} onSubmit={form.onSubmit} noValidate aria-label={tBoard('editTitle')}>
      {form.formError && <FormAlert>{form.formError}</FormAlert>}
      <BodyField form={form} label={t('bodyLabel')} multiline />
      <div className={styles.formActions}>
        <Button onClick={onDone}>{t('cancel')}</Button>
        <Button type="submit" variant="primary" disabled={form.saving}>
          {form.saving ? t('saving') : t('save')}
        </Button>
      </div>
    </form>
  );
}
