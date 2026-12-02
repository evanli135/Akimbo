// Right-click menus. Any widget calls `openMenu(e, items)` from its
// onContextMenu; one <ContextMenuHost/> (in App) renders the open menu at the
// pointer, kept on screen, with keyboard navigation and one level of submenus.
// Items show their hotkey (hotkeys.ts) so the menu doubles as a cheat sheet.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons';
import { KindIcon } from './KindIcon';

export type MenuEntry =
  | {
      label: string;
      icon?: string;
      /** Show a node kind's icon instead of `icon`. */
      kind?: string;
      /** Display form of the shortcut, e.g. "⌘D" (see hotkeys.ts `keyLabel`). */
      hotkey?: string;
      onSelect?: () => void;
      disabled?: boolean;
      /** Why it's disabled, or extra detail; shown as a tooltip. */
      hint?: string;
      danger?: boolean;
      checked?: boolean;
      submenu?: MenuEntry[];
    }
  | { heading: string }
  | 'sep';

type Item = Exclude<MenuEntry, 'sep' | { heading: string }>;
const isItem = (e: MenuEntry): e is Item => e !== 'sep' && !('heading' in e);

interface OpenMenu {
  x: number;
  y: number;
  items: MenuEntry[];
}

let current: OpenMenu | null = null;
let lastOrigin = { x: 0, y: 0 };

/** Where the most recent menu opened: for follow-up popovers (e.g. the icon picker). */
export function menuOrigin(): { x: number; y: number } {
  return lastOrigin;
}
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Open a menu at the pointer. Call from onContextMenu; it stops the event so outer widgets don't add theirs. */
export function openMenu(e: ReactMouseEvent | MouseEvent, items: MenuEntry[]): void {
  e.preventDefault();
  e.stopPropagation();
  // Trim leading/trailing/double separators left by conditional entries.
  const clean = items.filter((it, i, a) => it !== 'sep' || (i > 0 && i < a.length - 1 && a[i - 1] !== 'sep'));
  current = { x: e.clientX, y: e.clientY, items: clean };
  lastOrigin = { x: e.clientX, y: e.clientY };
  emit();
}

export function closeMenu(): void {
  if (!current) return;
  current = null;
  emit();
}

export function menuIsOpen(): boolean {
  return current !== null;
}

function useOpenMenu(): OpenMenu | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

/** Place a box of size w×h at (x, y), flipping/clamping so it stays inside the window. */
function place(x: number, y: number, w: number, h: number, flipX = 0): { left: number; top: number } {
  const pad = 6;
  let left = x;
  if (left + w > window.innerWidth - pad) left = flipX ? flipX - w : window.innerWidth - pad - w;
  let top = y;
  if (top + h > window.innerHeight - pad) top = Math.max(pad, window.innerHeight - pad - h);
  return { left: Math.max(pad, left), top };
}

function Panel({ items, x, y, flipX, depth, onBack }: { items: MenuEntry[]; x: number; y: number; flipX?: number; depth: number; onBack?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y, ready: false });
  const [active, setActive] = useState(-1);
  const [sub, setSub] = useState<{ index: number; x: number; y: number; flipX: number } | null>(null);
  const actionable = items.map((it, i) => (isItem(it) && !it.disabled ? i : -1)).filter((i) => i >= 0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPos({ ...place(x, y, r.width, r.height, flipX), ready: true });
  }, [x, y, flipX, items]);

  const openSub = (i: number) => {
    const row = ref.current?.querySelector<HTMLElement>(`[data-i="${i}"]`);
    if (!row) return;
    const r = row.getBoundingClientRect();
    setSub({ index: i, x: r.right - 2, y: r.top - 5, flipX: r.left + 2 });
  };

  const choose = (i: number) => {
    const it = items[i];
    if (!isItem(it) || it.disabled) return;
    if (it.submenu) return openSub(i);
    closeMenu();
    it.onSelect?.();
  };

  // Keyboard: only the deepest open panel listens.
  useEffect(() => {
    if (sub) return;
    const onKey = (e: KeyboardEvent) => {
      const at = actionable.indexOf(active);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        setActive(actionable[(at + step + actionable.length) % actionable.length] ?? -1);
      } else if (e.key === 'Enter' || (e.key === 'ArrowRight' && active >= 0)) {
        e.preventDefault();
        if (active >= 0) choose(active);
      } else if (e.key === 'ArrowLeft' && onBack) {
        e.preventDefault();
        onBack();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (onBack) onBack();
        else closeMenu();
      } else return;
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  return (
    <>
      <div
        ref={ref}
        className={`menu context-menu ${depth ? 'submenu' : ''}`}
        style={{ position: 'fixed', left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden' }}
        role="menu"
        onContextMenu={(e) => e.preventDefault()}
      >
        {items.map((it, i) => {
          if (it === 'sep') return <div key={i} className="cm-sep" />;
          if (!isItem(it)) return <div key={i} className="cm-heading">{it.heading}</div>;
          return (
            <button
              key={i}
              data-i={i}
              role="menuitem"
              className={`cm-item ${i === active || sub?.index === i ? 'active' : ''} ${it.danger ? 'danger' : ''}`}
              disabled={it.disabled}
              title={it.hint}
              onMouseEnter={() => {
                setActive(it.disabled ? -1 : i);
                if (it.submenu && !it.disabled) openSub(i);
                else setSub(null);
              }}
              onClick={() => choose(i)}
            >
              <span className="cm-icon">
                {it.checked !== undefined ? (
                  it.checked ? <Icon name="check" size={14} exact /> : null
                ) : it.kind ? (
                  <KindIcon kind={it.kind} size={18} />
                ) : it.icon ? (
                  <Icon name={it.icon} size={14} exact />
                ) : null}
              </span>
              <span className="cm-label">{it.label}</span>
              {it.hotkey && <kbd className="cm-key">{it.hotkey}</kbd>}
              {it.submenu && <Icon name="chevronRight" size={12} exact className="cm-more" />}
            </button>
          );
        })}
      </div>
      {sub && isItem(items[sub.index]) && (
        <Panel
          key={sub.index}
          items={(items[sub.index] as Item).submenu!}
          x={sub.x}
          y={sub.y}
          flipX={sub.flipX}
          depth={depth + 1}
          onBack={() => setSub(null)}
        />
      )}
    </>
  );
}

/** Renders whatever menu is open. Mount once, at the root. */
export function ContextMenuHost() {
  const menu = useOpenMenu();
  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('.context-menu')) return;
      closeMenu();
    };
    const blur = () => closeMenu();
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('wheel', away, true);
    window.addEventListener('blur', blur);
    window.addEventListener('resize', blur);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('wheel', away, true);
      window.removeEventListener('blur', blur);
      window.removeEventListener('resize', blur);
    };
  }, [menu]);
  if (!menu) return null;
  return createPortal(<Panel key={`${menu.x},${menu.y}`} items={menu.items} x={menu.x} y={menu.y} depth={0} />, document.body);
}
