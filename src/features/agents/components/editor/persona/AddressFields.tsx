import { memo } from 'react';
import { useLanguage } from '@/shared/i18n';
import { ADDRESS_KEYS, PERSONA_SLOT_MAX } from '@/shared/lib/persona';
import { TextField } from '@/shared/ui';
import type { AddressSlots } from '@/shared/types/domain';
import { tPersona } from '../../../i18n/persona';
import { filledAddress } from '../../../model/personaEdit';
import type { AddressKey } from '../../../model/personaEdit';
import styles from './AddressFields.module.css';

export interface AddressFieldsProps {
  address: AddressSlots;
  onChange: (key: AddressKey, value: string) => void;
}

/** 呼び方のタブの要約（指定した呼称を並べる。なければ null） */
export function addressSummary(address: AddressSlots): string | null {
  const [first, ...others] = filledAddress(address);
  if (!first) return null;
  return others.length > 0 ? tPersona('summaryMore', { first, count: others.length }) : first;
}

/** 第3層の呼称: 一人称・あなたの呼び方・仲間の呼び方・口癖（どれも任意、各40文字まで） */
export const AddressFields = memo(function AddressFields({ address, onChange }: AddressFieldsProps) {
  useLanguage();
  return (
    <div className={styles.content}>
      <p className={styles.hint}>{tPersona('addressHint', { max: PERSONA_SLOT_MAX })}</p>
      <div className={styles.slots}>
        {ADDRESS_KEYS.map((key) => (
          <TextField
            key={key}
            label={tPersona(`${key}Label`)}
            optional
            value={address[key]}
            onChange={(value) => onChange(key, value)}
            placeholder={tPersona(`${key}Placeholder`)}
            hint={key === 'catchphrase' ? tPersona('catchphraseHint') : undefined}
          />
        ))}
      </div>
    </div>
  );
});
