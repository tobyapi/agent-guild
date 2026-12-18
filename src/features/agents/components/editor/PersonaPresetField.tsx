import { useId, useRef, useState } from 'react';
import { Button, TextAreaField } from '@/shared/ui';
import { tEditor } from '../../i18n/editor';
import { appendPresetText, matchingPreset, previewPresets, searchPresets } from '../../model/personas/presetText';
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

interface PresetCatalogProps {
  label: string;
  presets: readonly AnyPreset[];
  matchedId: string | undefined;
  onApply: (preset: AnyPreset, action: PresetAction) => void;
}

/** プリセットの一覧。ふだんは先頭の数件（と選択中のもの）だけを見せ、「すべて表示」か検索で残りを出す */
function PresetCatalog({ label, presets, matchedId, onApply }: PresetCatalogProps) {
  const titleId = useId();
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const title = tEditor('presetTitle', { label });
  const searching = query.trim() !== '';
  const items = searching || expanded ? searchPresets(presets, query) : previewPresets(presets, matchedId);
  const collapsible = !searching && (expanded || items.length < presets.length);
  return (
    <section aria-labelledby={titleId} className={styles.catalog}>
      <div className={styles.heading}>
        <h4 id={titleId}>{title}</h4>
        <input
          className={styles.search}
          type="search"
          aria-label={tEditor('presetSearchLabel', { title })}
          placeholder={tEditor('presetSearch')}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.preventDefault();
          }}
        />
      </div>
      {items.length > 0 ? (
        <PresetOptions items={items} matchedId={matchedId} onApply={onApply} />
      ) : (
        <p className={styles.empty} role="status">
          {tEditor('presetNoMatch', { query: query.trim() })}
        </p>
      )}
      {collapsible && (
        <Button
          variant="link"
          size="sm"
          className={styles.more}
          aria-expanded={expanded}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? tEditor('presetShowLess') : tEditor('presetShowAll', { count: presets.length })}
        </Button>
      )}
    </section>
  );
}

export function PersonaPresetField({ label, value, onChange, presets, placeholder }: PersonaPresetFieldProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [change, setChange] = useState<{ before: string; after: string; action: PresetAction } | null>(null);
  const current = change?.after === value ? change : null;
  const matched = matchingPreset(presets, value);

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
      <PresetCatalog label={label} presets={presets} matchedId={matched?.id} onApply={apply} />
    </div>
  );
}
