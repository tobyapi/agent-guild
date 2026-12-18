import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { REACTION_CHOICES } from '@/shared/lib/reactions';
import { PICKER_COLUMNS, pickerMove } from '../model/reactions';
import { t } from '../i18n';
import styles from './ReactionPicker.module.css';

const GRID_STYLE = { '--reaction-columns': PICKER_COLUMNS } as CSSProperties;
const MOVE_KEYS = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'];

export interface ReactionPickerProps {
  id: string;
  /** 自分がいま付けている絵文字（なければ null）。チェック済みとして見せ、開いたときのフォーカスの位置にする */
  own: string | null;
  onPick: (emoji: string) => void;
  /** 選ばずに閉じる。returnFocus は開くボタンへフォーカスを戻すか（Esc は戻す。外を押した・Tab は戻さない） */
  onClose: (returnFocus: boolean) => void;
}

/** 一覧を切り取る祖先（スクロール領域）の上端。なければ窓の上端 */
function clipTop(element: HTMLElement): number {
  for (let node = element.parentElement; node; node = node.parentElement) {
    if (/^(auto|scroll|hidden|clip)$/.test(getComputedStyle(node).overflowY)) return node.getBoundingClientRect().top;
  }
  return 0;
}

/** バー（親）の上に開いたとき、スクロール領域の上端で切れないか。動きの途中の変形に左右されない位置で測る */
function fitsAbove(popover: HTMLElement): boolean {
  const bar = popover.parentElement;
  if (!bar) return true;
  return bar.getBoundingClientRect().top + bar.clientTop + popover.offsetTop >= clipTop(popover);
}

/**
 * リアクションの候補すべての一覧（menu）。発言のバーの「リアクション」ボタンから開く。
 * 開くと付けている絵文字（なければ先頭）へフォーカスし、矢印キー・Home・End で升目を動く。Enter・Space で選ぶ。
 * 付けているものをもう一度選ぶと外れる。Esc で閉じてボタンへ戻る。外を押す・Tab でも閉じる
 */
export function ReactionPicker({ id, own, onPick, onClose }: ReactionPickerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [placement, setPlacement] = useState<'above' | 'below'>('above');
  // 開いたときのフォーカスの位置（選ぶと一覧は閉じるので、開いているあいだは変えない）
  const [start] = useState(() => Math.max(0, REACTION_CHOICES.indexOf(own ?? '')));

  useLayoutEffect(() => {
    if (ref.current && !fitsAbove(ref.current)) setPlacement('below');
  }, []);

  useEffect(() => {
    itemRefs.current[start]?.focus({ preventScroll: true });
  }, [start]);

  useEffect(() => {
    // 外（バーの外）を押したら閉じる。フォーカスは押した先に任せる
    const onPointerDown = (event: MouseEvent) => {
      if (!ref.current?.parentElement?.contains(event.target as Node)) onClose(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [onClose]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    } else if (event.key === 'Tab') {
      onClose(false);
    } else if (MOVE_KEYS.includes(event.key)) {
      // 動けない向きでも、矢印キーで後ろの一覧をスクロールさせない
      event.preventDefault();
      const current = itemRefs.current.findIndex((item) => item === document.activeElement);
      const next = pickerMove(event.key, current, REACTION_CHOICES.length);
      if (next !== null) itemRefs.current[next]?.focus({ preventScroll: true });
    }
  };

  return (
    <div ref={ref} className={styles.popover} data-placement={placement} onKeyDown={onKeyDown}>
      <div id={id} role="menu" aria-label={t('reactionPicker')} className={styles.grid} style={GRID_STYLE}>
        {REACTION_CHOICES.map((emoji, index) => (
          <button
            key={emoji}
            ref={(element) => {
              itemRefs.current[index] = element;
            }}
            type="button"
            role="menuitemcheckbox"
            aria-checked={own === emoji}
            aria-label={t('reactionWith', { emoji })}
            title={t('reactionWith', { emoji })}
            tabIndex={-1}
            className={styles.option}
            onClick={() => onPick(emoji)}
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}
