import { useId, useRef, useState } from 'react';
import { Button, TextAreaField } from '@/shared/ui';
import { tEditor } from '../../i18n/editor';
import { appendPresetText, matchingPreset, searchPresets } from '../../model/personas/presetText';
import type { AnyPreset } from '../../model/personas/types';
import { PresetOptions } from './PresetOptions';
import styles from './PersonaPresetField.module.css';

export interface PersonaPresetFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  presets: readonly AnyPreset[];
  placeholder: string;
}

type PresetAction = 'replace' | 'append';

export function presetSummary(presets: readonly AnyPreset[], value: string): string {
  if (!value.trim()) return tEditor('personaUnset');
  return matchingPreset(presets, value)?.label ?? tEditor('personaCustom');
}

export function PersonaPresetField({ label, value, onChange, presets, placeholder }: PersonaPresetFieldProps) {
  const titleId = useId();
  const editorRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [change, setChange] = useState<{ before: string; after: string; action: PresetAction } | null>(null);
  const current = change?.after === value ? change : null;
  const matched = matchingPreset(presets, value);
  const title = tEditor('presetTitle', { label });
  const searchLabel = tEditor('presetSearchLabel', { title });
  const items = searchPresets(presets, query);

  const focusEditor = () => editorRef.current?.querySelector('textarea')?.focus();
  const apply = (preset: AnyPreset, action: PresetAction) => {
    const after = action === 'append' ? appendPresetText(value, preset.text) : preset.text;
    if (after === value) return;
    setChange({ before: value, after, action });
    onChange(after);
    focusEditor();
  };

  return (
    <div className={styles.content}>
      <div ref={editorRef} className={styles.current}>
        <TextAreaField
          label={label}
          optional
          value={value}
          onChange={(next) => {
            setChange(null);
            onChange(next);
          }}
          placeholder={placeholder}
          rows={2}
        />
        <div className={styles.feedback}>
          <span role="status">
            {current && tEditor(current.action === 'append' ? 'presetAppended' : 'replacedNotice')}
          </span>
          {current && (
            <Button
              variant="link"
              size="sm"
              onClick={() => {
                setChange(null);
                onChange(current.before);
                focusEditor();
              }}
            >
              {tEditor('undo')}
            </Button>
          )}
        </div>
      </div>
      <section aria-labelledby={titleId} className={styles.catalog}>
        <div className={styles.heading}>
          <h4 id={titleId}>{title}</h4>
          <input
            className={styles.search}
            type="search"
            aria-label={searchLabel}
            placeholder={tEditor('presetSearch')}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault();
            }}
          />
        </div>
        {items.length > 0 ? (
          <PresetOptions items={items} matchedId={matched?.id} onApply={apply} />
        ) : (
          <p className={styles.empty} role="status">
            {tEditor('presetNoMatch', { query: query.trim() })}
          </p>
        )}
      </section>
    </div>
  );
}
