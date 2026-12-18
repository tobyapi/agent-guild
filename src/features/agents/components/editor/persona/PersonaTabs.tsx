import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import styles from './PersonaTabs.module.css';

export interface PersonaTab {
  label: string;
  /** タブの下段に出す、いまの設定の要約 */
  summary: string;
  panel: ReactNode;
}

function tabAfterKey(key: string, index: number, count: number): number | undefined {
  if (key === 'ArrowRight') return (index + 1) % count;
  if (key === 'ArrowLeft') return (index + count - 1) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return undefined;
}

/**
 * 人格タブの中の小さなタブ（口調・呼び方・会話の文体）。タブに名前と要約を並べ、パネルは隠しても描いたままにする
 * （開いた候補や検索の入力を、タブを切り替えても保つ）
 */
export function PersonaTabs({ label, tabs }: { label: string; tabs: readonly PersonaTab[] }) {
  const id = useId();
  const [active, setActive] = useState(0);
  return (
    <div className={styles.workspace}>
      <div role="tablist" aria-label={label} className={styles.tabs}>
        {tabs.map((tab, index) => (
          <button
            key={index}
            type="button"
            role="tab"
            id={`${id}-tab-${index}`}
            aria-labelledby={`${id}-label-${index}`}
            aria-describedby={`${id}-summary-${index}`}
            aria-controls={`${id}-panel-${index}`}
            aria-selected={active === index}
            tabIndex={active === index ? 0 : -1}
            className={styles.tab}
            onClick={() => setActive(index)}
            onKeyDown={(event) => {
              const next = tabAfterKey(event.key, index, tabs.length);
              if (next === undefined) return;
              event.preventDefault();
              setActive(next);
              document.getElementById(`${id}-tab-${next}`)?.focus();
            }}
          >
            <span id={`${id}-label-${index}`} className={styles.tabLabel}>
              {tab.label}
            </span>
            <span id={`${id}-summary-${index}`} className={styles.tabSummary}>
              {tab.summary}
            </span>
          </button>
        ))}
      </div>
      {tabs.map((tab, index) => (
        <div
          key={index}
          id={`${id}-panel-${index}`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${index}`}
          hidden={active !== index}
          className={styles.panel}
        >
          {tab.panel}
        </div>
      ))}
    </div>
  );
}
