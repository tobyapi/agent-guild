import { useId, useState } from 'react';
import type { VoiceMode } from '@/shared/lib/voice';
import { Icon, IconButton } from '@/shared/ui';
import { tVoice } from '../../../i18n/voice';
import { VoiceCard } from './VoiceCard';
import styles from './VoiceStyleOption.module.css';

export interface VoiceStyleOptionProps {
  /** 文体（「組み立てを指定しない」には無い。あればルールと例を開ける） */
  mode?: VoiceMode;
  type: 'radio' | 'checkbox';
  name?: string;
  title: string;
  usage?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** 文体のカード1枚: 選ぶための入力と題・使いどころ、開くとルールと例が出るボタン（開くまで本文を読み込まない） */
export function VoiceStyleOption({ mode, type, name, title, usage, checked, onChange }: VoiceStyleOptionProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className={styles.option} data-checked={checked} data-open={open}>
      <label className={styles.choice}>
        <input
          className={styles.control}
          type={type}
          name={name}
          checked={checked}
          aria-labelledby={`${id}-label`}
          aria-describedby={usage ? `${id}-usage` : undefined}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className={styles.title} id={`${id}-label`}>
          {title}
        </span>
        {usage && (
          <span className={styles.usage} id={`${id}-usage`}>
            {usage}
          </span>
        )}
      </label>
      {mode && (
        <>
          <IconButton
            label={tVoice('cardToggle', { title })}
            className={styles.toggle}
            aria-expanded={open}
            aria-controls={`${id}-card`}
            onClick={() => setOpen((current) => !current)}
          >
            <Icon name="chevron" />
          </IconButton>
          <div id={`${id}-card`} className={styles.card} hidden={!open}>
            {open && <VoiceCard mode={mode} />}
          </div>
        </>
      )}
    </div>
  );
}
