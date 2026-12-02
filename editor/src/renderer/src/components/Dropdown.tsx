// Viewport-aware placement and dismissal shared by every floating panel
// (add-node and new-behavior menus, Combobox lists). The type-or-pick inputs
// themselves live in Combobox.tsx.

import { useCallback, useEffect, useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';

const GAP = 6; // between anchor and menu
const MARGIN = 10; // keep-out from the window edge

/**
 * Fixed-position style for a floating panel attached to `anchor`: opens below,
 * flips above when there's more room there, caps its height to the space
 * available, and slides horizontally to stay inside the window.
 * `align` picks which anchor edge the panel lines up with.
 */
export function useFloating(anchor: HTMLElement | null, panel: RefObject<HTMLElement>, opts: { align?: 'left' | 'right'; minWidth?: boolean; maxHeight?: number } = {}): CSSProperties {
  const { align = 'left', minWidth = false, maxHeight = 470 } = opts;
  const [style, setStyle] = useState<CSSProperties>({ visibility: 'hidden', top: 0, left: 0 });

  const place = useCallback(() => {
    const el = panel.current;
    if (!anchor || !el) return;
    const a = anchor.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const below = vh - a.bottom - GAP - MARGIN;
    const above = a.top - GAP - MARGIN;
    const natural = Math.min(el.scrollHeight, maxHeight);
    const flip = natural > below && above > below;
    const room = Math.max(80, flip ? above : below);
    const height = Math.min(natural, room);
    const width = Math.max(el.offsetWidth, minWidth ? a.width : 0);
    let left = align === 'right' ? a.right - width : a.left;
    left = Math.max(MARGIN, Math.min(left, vw - width - MARGIN));
    setStyle({
      left,
      top: flip ? a.top - GAP - height : a.bottom + GAP,
      maxHeight: room < maxHeight ? room : maxHeight,
      minWidth: minWidth ? a.width : undefined,
      transformOrigin: flip ? 'bottom' : 'top',
    });
  }, [anchor, panel, align, minWidth, maxHeight]);

  useLayoutEffect(place, [place]);
  useEffect(() => {
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [place]);
  return style;
}

/** Close on outside mousedown or Escape. */
export function useDismiss(panel: RefObject<HTMLElement>, anchor: HTMLElement | null, onClose: () => void): void {
  useEffect(() => {
    const off = (e: MouseEvent) => !panel.current?.contains(e.target as Node) && !anchor?.contains(e.target as Node) && onClose();
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('mousedown', off);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', off);
      window.removeEventListener('keydown', esc);
    };
  }, [panel, anchor, onClose]);
}
