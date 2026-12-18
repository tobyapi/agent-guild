import { textLength } from '@/shared/lib/validation';
import { TextAreaField, TextField } from '@/shared/ui';
import type { CardForm } from '../hooks/useCardForm';
import { t } from '../i18n';
import { BODY_MAX } from '../model/limits';

type BodyForm = Pick<
  CardForm<{ body: string }>,
  'draft' | 'setBody' | 'onBodyBlur' | 'onBodyKeyDown' | 'bodyError' | 'bodyFieldId'
>;

export interface BodyFieldProps {
  form: BodyForm;
  label: string;
  /**
   * 折り返して見せる入力欄（開いたときに入力する、足す・直すフォーム。開いたらフォーカスする）。
   * false なら1行の入力欄（黒板に書き足す欄）
   */
  multiline?: boolean;
  placeholder?: string;
  /** フォーカスの戻り先の名前（data-focus-key） */
  focusName?: string;
}

/** 記憶の本文の入力欄（字数を添える。Enter は送信） */
export function BodyField({ form, label, multiline, placeholder, focusName }: BodyFieldProps) {
  const hint = t('bodyCount', { count: textLength(form.draft.body.trim()), max: BODY_MAX });
  return (
    <div id={form.bodyFieldId}>
      {multiline ? (
        <TextAreaField
          label={label}
          value={form.draft.body}
          onChange={form.setBody}
          onBlur={form.onBodyBlur}
          onKeyDown={form.onBodyKeyDown}
          error={form.bodyError}
          hint={hint}
          placeholder={placeholder}
          rows={2}
          autoFocus
        />
      ) : (
        <TextField
          label={label}
          value={form.draft.body}
          onChange={form.setBody}
          onBlur={form.onBodyBlur}
          onKeyDown={form.onBodyKeyDown}
          error={form.bodyError}
          hint={hint}
          placeholder={placeholder}
          autoComplete="off"
          data-focus-key={focusName}
        />
      )}
    </div>
  );
}
