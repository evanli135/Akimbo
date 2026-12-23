// Name, icon and colour of anything the developer owns: instances, globals,
// their own classes and stages. Library classes keep their look.
// `openAppearance(point, target)` opens the picker; <AppearanceHost/> renders it.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type Dispatch } from 'react';
import { createPortal } from 'react-dom';
import { getKind } from '../model/kinds';
import { activeStage, classNameProblem, cleanClassName, type AppearanceTarget, type EditorAction, type EditorState } from '../model/store';
import type { Appearance } from '../model/types';
import { Icon } from './icons';

const ICONS: { group: string; names: string[] }[] = [
  { group: 'Characters', names: ['player', 'enemy', 'goblinHead', 'skull', 'batWings', 'ghostSheet', 'mushroomCap', 'spiderBody', 'slimeBlob', 'knight', 'wizard', 'king', 'frog', 'fish', 'agent'] },
  { group: 'Treasure', names: ['collectible', 'coinStack', 'heart', 'potion', 'key', 'gem', 'ring', 'crown', 'chest', 'moneyBag', 'trophy', 'scroll', 'backpack', 'star'] },
  { group: 'Power-ups', names: ['fireFlower', 'iceStaff', 'umbrella', 'hammer', 'bolt', 'wings', 'boots', 'feather', 'bubble', 'hourglass', 'magnet', 'wand'] },
  { group: 'Weapons', names: ['sword', 'swords', 'dagger', 'axe', 'spear', 'mace', 'bow', 'shield', 'bomb', 'shuriken', 'cannon'] },
  { group: 'Objects', names: ['goal', 'checkpoint', 'hazard', 'projectile', 'body', 'platform', 'spawner', 'crate', 'door', 'ladder', 'lever', 'pressButton', 'teleporter', 'bridge', 'bell', 'particles', 'sound', 'text', 'area'] },
  { group: 'Props', names: ['torch', 'barrel', 'sign', 'vase', 'lampPost', 'campfire', 'fence', 'pine', 'bush', 'rock', 'cloud', 'sun', 'moon'] },
  { group: 'World', names: ['stage', 'tilemap', 'snowflake', 'sprite', 'camera', 'node2d', 'directory', 'globe', 'image', 'library'] },
  { group: 'Symbols', names: ['gamepad', 'save', 'map', 'compass', 'speech', 'music', 'spark', 'ship', 'rule', 'check', 'goalTarget', 'lock', 'kernel', 'eye', 'keyboard', 'mouse', 'audio', 'branch', 'loop', 'fps', 'frames', 'tree', 'instanceMark', 'brand'] },
];

/** The schematic palette (styles.css signal colours) plus a few neutrals. */
// The classic 16-colour set, minus the ones that vanish on silver.
const COLORS = ['#0000a3', '#000080', '#008080', '#007a00', '#4a6e00', '#6e5200', '#a84800', '#c00000', '#800000', '#8a007a', '#5a2aa8', '#000000'];

// ── open / close ─────────────────────────────────────────────────────────────

interface Open {
  x: number;
  y: number;
  target: AppearanceTarget;
}
let current: Open | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function openAppearance(at: { x: number; y: number }, target: AppearanceTarget): void {
  current = { ...at, target };
  emit();
}
function close() {
  current = null;
  emit();
}

/** Open the picker under an element (e.g. the Inspector's icon). */
export function openAppearanceAt(el: Element, target: AppearanceTarget): void {
  const r = el.getBoundingClientRect();
  openAppearance({ x: r.left, y: r.bottom + 6 }, target);
}

// ── what the target is, and how to change it ────────────────────────────────

interface Subject {
  name: string;
  canRename: boolean;
  rename: (name: string) => AppearanceTarget | void;
  look: Appearance | undefined;
  /** What it looks like without its own look (from its class, or the default). */
  base: { icon: string; color?: string; category?: string };
  /** "Ghost 2 · instance of Ghost" */
  caption: string;
}

function subjectOf(t: AppearanceTarget, state: EditorState, dispatch: Dispatch<EditorAction>): Subject | null {
  const p = state.project;
  const kindBase = (kind: string) => {
    const d = getKind(kind);
    return { icon: d.glyph ?? d.icon, color: d.color, category: d.category };
  };
  if (t.type === 'instance') {
    const n = activeStage(state).nodes[t.id];
    if (!n) return null;
    return {
      name: n.name,
      canRename: true,
      rename: (name) => dispatch({ type: 'rename', id: n.id, name }),
      look: n.appearance,
      base: kindBase(n.kind),
      caption: `instance of ${n.kind}`,
    };
  }
  if (t.type === 'global') {
    const n = p.globals[t.id];
    if (!n) return null;
    return { name: n.name, canRename: true, rename: (name) => dispatch({ type: 'rename', id: n.id, name, target: 'global' }), look: n.appearance, base: kindBase(n.kind), caption: `global ${n.kind}` };
  }
  if (t.type === 'stage') {
    const st = p.stages.find((x) => x.id === t.id);
    if (!st) return null;
    return { name: st.name, canRename: true, rename: (name) => dispatch({ type: 'renameStage', id: st.id, name }), look: st.appearance, base: { icon: 'stage', category: 'core' }, caption: 'stage' };
  }
  if (t.type !== 'class') return null;
  const kind = t.kind;
  const c = p.classes.find((x) => x.kind === kind);
  if (!c) return null;
  const parent = getKind(c.extends);
  return {
    name: c.kind,
    canRename: true,
    rename: (name) => {
      const clean = cleanClassName(name);
      const refused = classNameProblem(p, c.kind, clean);
      dispatch({ type: 'renameClass', kind: c.kind, name: clean });
      return refused ? undefined : { type: 'class', kind: clean };
    },
    look: c.appearance,
    base: { icon: parent.glyph ?? parent.icon, color: parent.color, category: parent.category },
    caption: `your class · extends ${c.extends}`,
  };
}

// ── the picker ───────────────────────────────────────────────────────────────

function Picker({ open, state, dispatch }: { open: Open; state: EditorState; dispatch: Dispatch<EditorAction> }) {
  const ref = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState(open.target);
  const [pos, setPos] = useState({ left: open.x, top: open.y, ready: false });
  const subject = subjectOf(target, state, dispatch);
  const [name, setName] = useState(subject?.name ?? '');
  useEffect(() => setName(subject?.name ?? ''), [subject?.name]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const pad = 8;
    setPos({
      left: Math.max(pad, Math.min(open.x, window.innerWidth - pad - r.width)),
      top: open.y + r.height > window.innerHeight - pad ? Math.max(pad, window.innerHeight - pad - r.height) : open.y,
      ready: true,
    });
  }, [open.x, open.y]);

  useEffect(() => {
    const away = (e: PointerEvent) => e.target instanceof Element && !e.target.closest('.appearance-picker') && close();
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', esc, true);
    };
  }, []);

  if (!subject) return null;
  const icon = subject.look?.icon ?? subject.base.icon;
  const color = subject.look?.color;
  const set = (patch: { icon?: string | null; color?: string | null }) => dispatch({ type: 'setAppearance', target, ...patch });
  const commitName = () => {
    const v = name.trim();
    if (!v || v === subject.name) return setName(subject.name);
    setName(subject.name);
    const next = subject.rename(v);
    if (next) setTarget(next);
  };

  return (
    <div ref={ref} className="menu appearance-picker" style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden' }} onContextMenu={(e) => e.preventDefault()}>
      <div className="ap-head">
        <span className={`ap-preview cat-${subject.base.category ?? 'core'}`} style={color ? { color } : subject.base.color ? { color: subject.base.color } : undefined}>
          <Icon name={icon} size={30} exact />
        </span>
        <div className="ap-title">
          <input
            className="ap-name"
            value={name}
            disabled={!subject.canRename}
            spellCheck={false}
            onChange={(e) => setName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') setName(subject.name);
            }}
          />
          <span className="ap-caption">{subject.caption}</span>
        </div>
        <button className="icon-btn sm" title="Close (Esc)" onClick={close}>
          <Icon name="x" size={14} exact />
        </button>
      </div>

      <div className="ap-section">
        <div className="ap-label">
          Colour
          {color && (
            <button className="ap-reset" onClick={() => set({ color: null })}>
              <Icon name="revert" size={12} exact /> default
            </button>
          )}
        </div>
        <div className="ap-swatches">
          <button className={`ap-swatch default ${!color ? 'on' : ''}`} title="Default (from its class)" onClick={() => set({ color: null })} style={{ color: subject.base.color }}>
            <span className={`cat-${subject.base.category ?? 'core'}`} />
          </button>
          {COLORS.map((c) => (
            <button key={c} className={`ap-swatch ${color?.toLowerCase() === c ? 'on' : ''}`} style={{ background: c }} title={c} onClick={() => set({ color: c })} />
          ))}
          <label className={`ap-swatch custom ${color && !COLORS.includes(color.toLowerCase()) ? 'on' : ''}`} title="Custom colour" style={color && !COLORS.includes(color.toLowerCase()) ? { background: color } : undefined}>
            <input type="color" value={color ?? '#0000a3'} onChange={(e) => set({ color: e.target.value })} />
            <Icon name="plus" size={12} exact />
          </label>
        </div>
      </div>

      <div className="ap-section ap-icons">
        <div className="ap-label">
          Icon
          {subject.look?.icon && (
            <button className="ap-reset" onClick={() => set({ icon: null })}>
              <Icon name="revert" size={12} exact /> default
            </button>
          )}
        </div>
        {ICONS.map((g) => (
          <div key={g.group} className="ap-group">
            <div className="ap-group-label">{g.group}</div>
            <div className="ap-grid" style={color ? { color } : undefined}>
              {g.names.map((n) => (
                <button key={n} className={`ap-icon ${icon === n ? 'on' : ''} ${!color ? `cat-${subject.base.category ?? 'core'}` : ''}`} title={n} onClick={() => set({ icon: n === subject.base.icon ? null : n })}>
                  <Icon name={n} size={20} exact />
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>

      {(subject.look?.icon || subject.look?.color) && (
        <div className="ap-foot">
          <button className="btn sm ghost" onClick={() => set({ icon: null, color: null })}>
            <Icon name="revert" size={12} exact /> Reset look
          </button>
        </div>
      )}
    </div>
  );
}

/** Renders the open picker. Mount once, at the root. */
export function AppearanceHost({ state, dispatch }: { state: EditorState; dispatch: Dispatch<EditorAction> }) {
  const open = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => current,
  );
  if (!open) return null;
  return createPortal(<Picker key={`${open.x},${open.y}`} open={open} state={state} dispatch={dispatch} />, document.body);
}

/** Can this be restyled? Everything but library classes. */
export function canRestyle(t: AppearanceTarget, state: EditorState): boolean {
  if (t.type !== 'class') return true;
  const kind = t.kind;
  return state.project.classes.some((c) => c.kind === kind);
}
