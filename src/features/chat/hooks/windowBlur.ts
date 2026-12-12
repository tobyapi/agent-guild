// Edge ではタブや窓の切り替えでも focusout が届く。元の要素が復帰先の間だけ行と画像を残す。
export function isWindowBlur(event: FocusEvent) {
  return event.relatedTarget === null && event.target === document.activeElement && !document.hasFocus();
}
