import { memo, useId, useState } from 'react';
import { useLanguage } from '@/shared/i18n';
import { normalizeVoice, VOICE_GROUPS, voiceModesIn } from '@/shared/lib/voice';
import type { VoiceMode } from '@/shared/lib/voice';
import type { VoiceSettings } from '@/shared/types/domain';
import { tVoice } from '../../i18n/voice';
import { searchVoiceModes, selectedVoiceTitles } from '../../model/voiceCatalog';
import { VoiceStyleOption } from './persona/VoiceStyleOption';
import styles from './VoiceFields.module.css';

export interface VoiceFieldsProps {
  value: VoiceSettings;
  onChange: (value: VoiceSettings) => void;
}

/** 選び直し: remove を外して add を足す（どちらも省ける） */
type StyleChange = (remove: string | undefined, add: string | undefined) => void;

interface VoiceGroupProps {
  group: (typeof VOICE_GROUPS)[number];
  /** この分類で見せる文体（検索に合うもの） */
  modes: readonly VoiceMode[];
  /** 「組み立て」のラジオボタンの name */
  name: string;
  chosen: readonly string[];
  /** 選んでいる組み立て */
  structure: VoiceMode | undefined;
  onChange: StyleChange;
}

/** 分類1つ分の文体。「組み立て」は1つまで（選び直すと入れ替わる）、ほかの分類は複数を選べる */
function VoiceGroup({ group, modes, name, chosen, structure, onChange }: VoiceGroupProps) {
  const hintId = useId();
  const single = group === 'structure';
  return (
    <fieldset className={styles.group} aria-describedby={hintId}>
      <legend className={styles.legend}>{tVoice(group)}</legend>
      <p id={hintId} className={styles.hint}>
        {tVoice(single ? 'structureHint' : 'multiHint')}
      </p>
      <div className={styles.list}>
        {single && (
          <VoiceStyleOption
            type="radio"
            name={name}
            title={tVoice('structureNone')}
            checked={!structure}
            onChange={() => onChange(structure?.id, undefined)}
          />
        )}
        {modes.map((mode) => (
          <VoiceStyleOption
            key={mode.id}
            mode={mode}
            type={single ? 'radio' : 'checkbox'}
            name={single ? name : undefined}
            title={mode.title}
            usage={mode.usage}
            checked={chosen.includes(mode.id)}
            onChange={(checked) =>
              single
                ? onChange(structure?.id, mode.id)
                : onChange(checked ? undefined : mode.id, checked ? mode.id : undefined)
            }
          />
        ))}
      </div>
    </fieldset>
  );
}

/**
 * 会話の文体（18種）。題・使いどころ・別名は画面の言語で出し、名前や別名で探せる。
 * 各カードを開くと、その文体のルールと例を読める
 */
export const VoiceFields = memo(function VoiceFields({ value, onChange }: VoiceFieldsProps) {
  const name = useId();
  const language = useLanguage();
  const [query, setQuery] = useState('');
  const modes = voiceModesIn(language);
  const shown = searchVoiceModes(modes, query);
  const chosen = value.styles;
  const selectedTitles = selectedVoiceTitles(value, modes);
  const structure = modes.find((mode) => mode.group === 'structure' && chosen.includes(mode.id));
  const changeStyle: StyleChange = (remove, add) => {
    const remaining = chosen.filter((item) => item !== remove);
    onChange(normalizeVoice({ styles: add ? [...remaining, add] : remaining }));
  };

  return (
    <div className={styles.content}>
      <p className={styles.hint}>{tVoice('hint')}</p>
      {selectedTitles.length > 0 && (
        <ul className={styles.selected} aria-label={tVoice('selectedLabel')}>
          {selectedTitles.map((title) => (
            <li key={title}>{title}</li>
          ))}
        </ul>
      )}
      <input
        className={styles.search}
        type="search"
        aria-label={tVoice('searchLabel')}
        placeholder={tVoice('searchPlaceholder')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          // 検索の Enter で編集フォームを送らない
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault();
        }}
      />
      {shown.length === 0 && (
        <p className={styles.empty} role="status">
          {tVoice('noMatch', { query: query.trim() })}
        </p>
      )}
      {VOICE_GROUPS.map((group) => {
        const groupModes = shown.filter((mode) => mode.group === group);
        return groupModes.length === 0 ? null : (
          <VoiceGroup
            key={group}
            group={group}
            modes={groupModes}
            name={name}
            chosen={chosen}
            structure={structure}
            onChange={changeStyle}
          />
        );
      })}
    </div>
  );
});
