import { Button, FormAlert, SelectField } from '@/shared/ui';
import type { SegmentOption } from '@/shared/ui';
import type { MemoryClass } from '@/shared/types/domain';
import { useCardForm } from '../hooks/useCardForm';
import { t } from '../i18n';
import { formatCount } from '../model/format';
import type { LedgerChannel } from '../model/ledger';
import { IMPORTANCE_LEVELS, MEMORY_CLASSES } from '../model/validation';
import type { CardDraft } from '../model/validation';
import { BodyField } from './BodyField';
import { ChoiceRow } from './ChoiceRow';
import styles from './CardForm.module.css';

export interface CardFormProps {
  /** add は置き場所（刻印かエピソードか）と範囲も選ぶ。edit は本文・忘れる速さ・重要度だけ */
  mode: 'add' | 'edit';
  initial: CardDraft;
  channels: ReadonlyArray<LedgerChannel>;
  /** 刻印の容量（説明に使う） */
  coreLimit: number;
  /** 保存する（本文は前後の空白を削って渡る）。失敗は投げる */
  save: (draft: CardDraft) => Promise<unknown>;
  onSaved: () => void;
  onCancel: () => void;
}

const classOptions = (): SegmentOption<MemoryClass>[] =>
  MEMORY_CLASSES.map((value) => ({ value, label: t(`class_${value}`) }));

/** 重要度 1〜5（両端だけ「低い」「高い」を添える） */
function importanceOptions(): SegmentOption<string>[] {
  const last = IMPORTANCE_LEVELS.length - 1;
  return IMPORTANCE_LEVELS.map((level, index) => {
    const value = String(level);
    if (index === 0) return { value, label: t('importanceLow', { value }) };
    return { value, label: index === last ? t('importanceHigh', { value }) : value };
  });
}

/** 記憶を足す・直すフォーム（一覧の中に開く）。保存の失敗はどの入力のことか分からないので、先頭に帯で出す */
export function CardForm({ mode, initial, channels, coreLimit, save, onSaved, onCancel }: CardFormProps) {
  const form = useCardForm({ initial, save, onSaved });
  const { draft } = form;
  const adding = mode === 'add';
  return (
    <form
      className={styles.form}
      onSubmit={form.onSubmit}
      noValidate
      aria-label={adding ? t('addTitle') : t('editTitle')}
    >
      {form.formError && <FormAlert>{form.formError}</FormAlert>}
      <BodyField form={form} label={t('bodyLabel')} multiline />
      <div className={styles.choices}>
        <ChoiceRow
          label={t('classLabel')}
          value={draft.class}
          options={classOptions()}
          hint={t(`classHint_${draft.class}`)}
          onChange={(value) => form.update({ class: value })}
        />
        <ChoiceRow
          label={t('importanceLabel')}
          value={String(draft.importance)}
          options={importanceOptions()}
          hint={t('importanceHint')}
          onChange={(value) => form.update({ importance: Number(value) })}
        />
      </div>
      {adding && <Placement draft={draft} channels={channels} coreLimit={coreLimit} onChange={form.update} />}
      <div className={styles.actions}>
        <Button onClick={onCancel}>{t('cancel')}</Button>
        <Button type="submit" variant="primary" disabled={form.saving}>
          {form.saving ? t('saving') : adding ? t('add') : t('save')}
        </Button>
      </div>
    </form>
  );
}

interface PlacementProps {
  draft: CardDraft;
  channels: ReadonlyArray<LedgerChannel>;
  coreLimit: number;
  onChange: (patch: Partial<CardDraft>) => void;
}

/** 足すときだけ選ぶ: 置き場所（エピソード・刻印）と範囲（全体・チャンネル） */
function Placement({ draft, channels, coreLimit, onChange }: PlacementProps) {
  return (
    <div className={styles.choices}>
      <ChoiceRow
        label={t('kindLabel')}
        value={draft.kind}
        options={[
          { value: 'episode', label: t('kind_episode') },
          { value: 'core', label: t('kind_core') },
        ]}
        hint={t(`kindHint_${draft.kind}`, { limit: formatCount(coreLimit) })}
        onChange={(kind) => onChange({ kind })}
      />
      <SelectField
        label={t('scopeLabel')}
        value={draft.channelId ?? ''}
        hint={t('scopeHint')}
        onChange={(value) => onChange({ channelId: value === '' ? null : value })}
      >
        <option value="">{t('scopeGlobal')}</option>
        {channels.map((channel) => (
          <option key={channel.id} value={channel.id}>
            {t('scopeChannel', { name: channel.name })}
          </option>
        ))}
      </SelectField>
    </div>
  );
}
