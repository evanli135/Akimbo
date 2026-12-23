// Editor actions: one place that defines what each action is called, its
// hotkey, and what it does, so right-click menus and the keyboard always
// agree. Menus for each kind of widget are built here too.

import type { Dispatch } from 'react';
import { isBlockKind, requestPaint, tilemapsOf } from '../model/terrain';
import { allKinds, getKind, inLibrary, isKindOf, registeredKinds, scopeOf, subclasses } from '../model/kinds';
import { activeStage, instancesOf, isCustomized, unregisterBlocker, type EditorAction, type EditorState } from '../model/store';
import type { SceneNode, Vec2 } from '../model/types';
import { closeMenu, menuOrigin, type MenuEntry } from './ContextMenu';
import { openAppearance } from './Appearance';
import type { IconId } from './icons';

export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/** "Mod+Shift+D" → "⌘⇧D" on macOS, "Ctrl+Shift+D" elsewhere. Alternatives split on "|"; the first is shown. */
export function keyLabel(keys: string): string {
  const first = keys.split('|')[0];
  const names: Record<string, string> = isMac
    ? { Mod: '⌘', Shift: '⇧', Alt: '⌥', Delete: '⌫', Backspace: '⌫', Escape: 'Esc', Space: 'Space', Enter: '↵' }
    : { Mod: 'Ctrl', Shift: 'Shift', Alt: 'Alt', Delete: 'Del', Backspace: 'Backspace', Escape: 'Esc', Space: 'Space', Enter: 'Enter' };
  const parts = first.split('+').map((p) => names[p] ?? p.toUpperCase());
  return isMac ? parts.join('') : parts.join('+');
}

function matches(keys: string, e: KeyboardEvent): boolean {
  return keys.split('|').some((combo) => {
    const parts = combo.split('+');
    const key = parts[parts.length - 1];
    const mod = parts.includes('Mod');
    const want = { meta: mod && isMac, ctrl: mod && !isMac, shift: parts.includes('Shift'), alt: parts.includes('Alt') };
    if (e.metaKey !== want.meta || e.ctrlKey !== want.ctrl || e.altKey !== want.alt) return false;
    // '?' arrives shifted; don't demand Shift be spelled out for symbols.
    if (key.length === 1 && !/[a-z0-9]/i.test(key)) return e.key === key;
    if (e.shiftKey !== want.shift) return false;
    if (key === 'Space') return e.code === 'Space';
    if (/^[0-9]$/.test(key)) return e.code === `Digit${key}`;
    return e.key.toLowerCase() === key.toLowerCase();
  });
}

// ── UI requests the action layer can't do itself (handled by the owning panel) ──

// ── Viewport tools: the toolbar, the hotkeys and the HUD hint all read this list ──

export type Tool = 'select' | 'move' | 'paint' | 'pan';
export const TOOLS: { id: Tool; icon: IconId; label: string; key: string; hint: string; desc: string }[] = [
  { id: 'select', icon: 'pointer', label: 'Select', key: 'Q', hint: 'scroll to zoom · right-drag to pan', desc: 'Click a node to inspect it. Click a block to inspect that cell: edit just it, every block of its class, or make a new block type from it.' },
  { id: 'move', icon: 'move', label: 'Move', key: 'W', hint: 'drag a node or block to move it · S toggles snap', desc: 'Drag a node to move it, or drag a block to another empty cell. Background art stays put.' },
  { id: 'paint', icon: 'brush', label: 'Paint tiles', key: 'B', hint: 'drag to paint · ⌥ erases · right-drag to pan', desc: 'Paint blocks into a tilemap. Hold ⌥ (or pick the eraser) to erase.' },
  { id: 'pan', icon: 'hand', label: 'Pan', key: 'P', hint: 'drag to pan · scroll to zoom', desc: 'Drag to look around the stage. Scroll to zoom.' },
];

export type UiRequest = 'rename' | 'deploy' | 'shortcuts' | 'guide' | `guide:${string}` | 'docs' | `docs:${string}` | 'art' | `art:${string}` | 'fit' | 'grid' | 'snap' | `tool:${Tool}`;
export const UI_EVENT = 'akimbo:ui';

/** "Show me this behavior": the Inspector opens its Behaviors tab with that card expanded. */
export const GOTO_BEHAVIOR_EVENT = 'akimbo:goto-behavior';
/** `key` is "Owner.Behavior", as the engine reports it. */
export function requestBehavior(key: string): void {
  window.dispatchEvent(new CustomEvent(GOTO_BEHAVIOR_EVENT, { detail: { key } }));
}

export function requestUi(what: UiRequest): void {
  if (what === 'rename') {
    const input = document.querySelector<HTMLInputElement>('.side-panel .name-input:not(:disabled)');
    if (input) {
      input.focus();
      input.select();
    }
    return;
  }
  window.dispatchEvent(new CustomEvent(UI_EVENT, { detail: what }));
}

// ── The action table ─────────────────────────────────────────────────────────

export interface Ctx {
  state: EditorState;
  dispatch: Dispatch<EditorAction>;
}

export interface Action {
  id: string;
  label: string;
  group: 'Edit' | 'Playback' | 'Nodes' | 'Classes' | 'View' | 'Help';
  keys: string;
  /** Can it run right now? (Menus grey it out; the keyboard ignores it.) */
  when?: (c: Ctx) => boolean;
  run: (c: Ctx) => void;
}

const selectedInstance = (c: Ctx): SceneNode | undefined => (c.state.selection?.type === 'instance' ? activeStage(c.state).nodes[c.state.selection.id] : undefined);
const selectedKind = (c: Ctx): string | undefined => {
  const sel = c.state.selection;
  if (!sel) return undefined;
  if (sel.type === 'class') return sel.kind;
  if (sel.type === 'global') return c.state.project.globals[sel.id]?.kind;
  return selectedInstance(c)?.kind;
};
const nonRoot = (c: Ctx) => {
  const n = selectedInstance(c);
  return !!n && n.parent !== null;
};

export const ACTIONS: Action[] = [
  {
    id: 'edit.undo',
    label: 'Undo',
    group: 'Edit',
    keys: 'Mod+Z',
    when: (c) => c.state.play === 'stopped' && c.state.history.past.length > 0,
    run: (c) => c.dispatch({ type: 'undo' }),
  },
  {
    id: 'edit.redo',
    label: 'Redo',
    group: 'Edit',
    keys: 'Mod+Shift+Z|Mod+Y',
    when: (c) => c.state.play === 'stopped' && c.state.history.future.length > 0,
    run: (c) => c.dispatch({ type: 'redo' }),
  },

  { id: 'play.toggle', label: 'Play / Pause', group: 'Playback', keys: 'Space', run: (c) => c.dispatch({ type: 'togglePlay' }) },
  { id: 'play.step', label: 'Step one tick', group: 'Playback', keys: '.', when: (c) => c.state.play !== 'running', run: (c) => c.dispatch({ type: 'stepTick' }) },
  { id: 'play.stop', label: 'Stop', group: 'Playback', keys: 'Escape', when: (c) => c.state.play !== 'stopped', run: (c) => c.dispatch({ type: 'stopPlay' }) },

  { id: 'node.deploy', label: 'Deploy node…', group: 'Nodes', keys: 'A', run: (c) => (c.dispatch({ type: 'setView', view: 'scene' }), setTimeout(() => requestUi('deploy'))) },
  { id: 'node.rename', label: 'Rename', group: 'Nodes', keys: 'F2', when: (c) => nonRoot(c) || c.state.selection?.type === 'class', run: () => requestUi('rename') },
  { id: 'node.duplicate', label: 'Duplicate', group: 'Nodes', keys: 'Mod+D', when: nonRoot, run: (c) => c.dispatch({ type: 'duplicateNode', id: selectedInstance(c)!.id }) },
  {
    id: 'node.visible',
    label: 'Hide / Show',
    group: 'Nodes',
    keys: 'H',
    when: (c) => nonRoot(c) && isKindOf(selectedInstance(c)!.kind, 'Node2D'),
    run: (c) => {
      const n = selectedInstance(c)!;
      c.dispatch({ type: 'setField', target: 'instance', id: n.id, key: 'visible', value: n.values.visible === false });
    },
  },
  {
    id: 'node.parent',
    label: 'Select parent',
    group: 'Nodes',
    keys: 'Escape',
    when: (c) => c.state.play === 'stopped' && nonRoot(c),
    run: (c) => c.dispatch({ type: 'select', selection: { type: 'instance', id: selectedInstance(c)!.parent! } }),
  },
  // Plain Backspace is too easy to hit by accident; deleting takes Delete or Mod+Backspace (and can be undone).
  { id: 'node.delete', label: 'Delete', group: 'Nodes', keys: 'Mod+Backspace|Delete', when: nonRoot, run: (c) => c.dispatch({ type: 'deleteNode', id: selectedInstance(c)!.id }) },

  {
    id: 'class.open',
    label: 'Open class',
    group: 'Classes',
    keys: 'C',
    when: (c) => !!selectedKind(c) && c.state.selection?.type !== 'class',
    run: (c) => c.dispatch({ type: 'select', selection: { type: 'class', kind: selectedKind(c)! } }),
  },
  {
    id: 'class.extend',
    label: 'New subclass',
    group: 'Classes',
    keys: 'Mod+Shift+N',
    when: (c) => {
      const k = selectedKind(c);
      return !!k && k !== 'Stage' && scopeOf(k) === 'stage';
    },
    run: (c) => c.dispatch({ type: 'addClass', base: selectedKind(c)! }),
  },

  { id: 'view.scene', label: 'Scene', group: 'View', keys: 'Mod+1', run: (c) => c.dispatch({ type: 'setView', view: 'scene' }) },
  { id: 'view.classes', label: 'Classes', group: 'View', keys: 'Mod+2', run: (c) => c.dispatch({ type: 'setView', view: 'classes' }) },
  { id: 'view.library', label: 'Library', group: 'View', keys: 'Mod+3', run: (c) => c.dispatch({ type: 'setView', view: 'library' }) },
  { id: 'view.fit', label: 'Back to stage camera', group: 'View', keys: 'F', when: (c) => c.state.play === 'stopped', run: () => requestUi('fit') },
  ...TOOLS.map((t): Action => ({ id: `tool.${t.id}`, label: t.label, group: 'View', keys: t.key, when: (c) => c.state.play === 'stopped', run: () => requestUi(`tool:${t.id}`) })),
  { id: 'view.grid', label: 'Toggle grid', group: 'View', keys: 'G', run: () => requestUi('grid') },
  { id: 'view.snap', label: 'Toggle snapping', group: 'View', keys: 'S', run: () => requestUi('snap') },

  { id: 'view.art', label: 'Art Studio', group: 'View', keys: 'Mod+Shift+A', run: () => requestUi('art') },
  { id: 'help.guide', label: 'Guide', group: 'Help', keys: 'F1', run: () => requestUi('guide') },
  { id: 'help.docs', label: 'Docs: manual and class reference', group: 'Help', keys: 'Shift+F1', run: () => requestUi('docs') },
  { id: 'help.shortcuts', label: 'Keyboard shortcuts', group: 'Help', keys: '?', run: () => requestUi('shortcuts') },
];

const byId = new Map(ACTIONS.map((a) => [a.id, a]));

/** Handle a keydown: run the first action whose hotkey matches and that can run. */
export function handleHotkey(e: KeyboardEvent, c: Ctx): boolean {
  const t = e.target as Element | null;
  if (t instanceof Element && t.closest('input, textarea, select, [contenteditable], .cm-editor')) return false;
  // While the game runs, plain keys belong to it (Space jumps); only modified shortcuts reach the editor.
  const playing = c.state.play !== 'stopped';
  for (const a of ACTIONS) {
    if (playing && !a.keys.includes('Mod+')) continue;
    if (!matches(a.keys, e)) continue;
    if (a.when && !a.when(c)) continue;
    e.preventDefault();
    closeMenu();
    a.run(c);
    return true;
  }
  return false;
}

/** A menu entry for an action, carrying its label, hotkey and enabled state. */
export function act(id: string, c: Ctx, extra: Partial<Extract<MenuEntry, { label: string }>> = {}): MenuEntry {
  const a = byId.get(id)!;
  const enabled = !a.when || a.when(c);
  return { label: a.label, hotkey: keyLabel(a.keys), disabled: !enabled, onSelect: () => a.run(c), ...extra };
}

// ── Menus per widget ─────────────────────────────────────────────────────────

/** Registered classes that can be deployed in a stage, as a submenu. */
function deployMenu(c: Ctx, parentId: string, values?: (kind: string) => Record<string, unknown> | undefined): MenuEntry[] {
  const kinds = allKinds().filter((k) => !k.abstract && k.kind !== 'Stage' && scopeOf(k.kind) === 'stage' && !isBlockKind(k.kind));
  const entries: MenuEntry[] = kinds.map((k) => ({
    label: k.label,
    kind: k.kind,
    onSelect: () => c.dispatch({ type: 'addNode', kind: k.kind, parentId, values: values?.(k.kind) as never }),
  }));
  entries.push('sep', { label: 'More in the library…', icon: 'library', onSelect: () => c.dispatch({ type: 'setView', view: 'library' }) });
  return entries;
}

/** Right-click on an instance (scene tree row or the viewport). Selects it first. */
export function instanceMenu(c: Ctx, id: string): MenuEntry[] {
  const st = activeStage(c.state);
  const node = st.nodes[id];
  if (!node) return [];
  const sel: Ctx = { ...c, state: { ...c.state, selection: { type: 'instance', id } } };
  c.dispatch({ type: 'select', selection: { type: 'instance', id } });
  const root = node.parent === null;
  const hidden = node.values.visible === false;
  return [
    { heading: root ? st.name : node.name === node.kind ? node.name : `${node.name} · ${node.kind}` },
    { label: 'Deploy child', icon: 'plus', submenu: deployMenu(c, id) },
    'sep',
    ...(root
      ? []
      : [
          act('node.rename', sel, { icon: 'brush', onSelect: () => setTimeout(() => requestUi('rename')) }),
          act('node.duplicate', sel, { icon: 'frames' }),
          act('node.visible', sel, { icon: hidden ? 'eye' : 'eyeOff', label: hidden ? 'Show' : 'Hide' }),
          act('node.parent', sel, { icon: 'tree' }),
        ]),
    'sep',
    { label: 'Name, icon & colour…', icon: 'brush', onSelect: () => openAppearance(menuOrigin(), root ? { type: 'stage', id: st.id } : { type: 'instance', id }) },
    'sep',
    act('class.open', sel, { icon: 'classMark', label: `Open class ${node.kind}` }),
    act('class.extend', sel, { icon: 'spark', label: `New subclass of ${node.kind}` }),
    'sep',
    ...(root ? [] : [act('node.delete', sel, { icon: 'trash', danger: true })]),
  ];
}

/** Right-click on a class (Classes view, Library, or a class pill). */
export function classMenu(c: Ctx, kind: string): MenuEntry[] {
  const p = c.state.project;
  const def = getKind(kind);
  const registered = !inLibrary(kind) || registeredKinds(p).has(kind);
  const st = activeStage(c.state);
  const sel: Ctx = { ...c, state: { ...c.state, selection: { type: 'class', kind } } };
  if (!registered) {
    return [
      { heading: `${def.label} · library` },
      { label: 'Add to project', icon: 'plus', onSelect: () => c.dispatch({ type: 'registerClass', kind }) },
    ];
  }
  const custom = !def.builtin;
  const count = instancesOf(p, kind).length;
  const canDelete = custom && count === 0 && subclasses(kind).length === 0;
  const blocker = inLibrary(kind) ? unregisterBlocker(p, kind) : null;
  const block = isBlockKind(kind);
  const map = tilemapsOf(st)[0];
  const deployable = !def.abstract && kind !== 'Stage' && scopeOf(kind) === 'stage' && !block;
  return [
    { heading: `${def.abstract ? def.label.toUpperCase() : def.label} · ${def.abstract ? 'group' : custom ? 'your class' : 'library class'}` },
    { label: 'Open class', icon: 'classMark', onSelect: () => c.dispatch({ type: 'select', selection: { type: 'class', kind } }) },
    ...(deployable ? [{ label: `Deploy into ${st.name}`, icon: 'plus', onSelect: () => c.dispatch({ type: 'addNode', kind, parentId: st.rootId }) } as MenuEntry] : []),
    ...(block ? [{ label: map ? `Paint into ${map.name}` : 'Paint (add a tilemap first)', icon: 'brush', disabled: !map, onSelect: () => map && requestPaint(map.id, kind) } as MenuEntry] : []),
    act('class.extend', sel, { icon: 'spark' }),
    { label: 'Open in Docs', icon: 'scroll', onSelect: () => requestUi(`docs:class/${kind}`) },
    'sep',
    ...(custom ? [{ label: 'Name, icon & colour…', icon: 'brush', onSelect: () => openAppearance(menuOrigin(), { type: 'class', kind }) } as MenuEntry] : []),
    ...(custom
      ? [
          act('node.rename', sel, {
            icon: 'brush',
            onSelect: () => {
              c.dispatch({ type: 'select', selection: { type: 'class', kind } });
              setTimeout(() => requestUi('rename'));
            },
          }),
        ]
      : []),
    ...(inLibrary(kind) && isCustomized(p, kind)
      ? [{ label: 'Reset to library default', icon: 'revert', onSelect: () => window.confirm(`Reset ${def.label} to the library default?`) && c.dispatch({ type: 'resetClass', kind }) } as MenuEntry]
      : []),
    'sep',
    ...(inLibrary(kind) && !blocker ? [{ label: 'Remove from project', icon: 'x', danger: true, onSelect: () => c.dispatch({ type: 'unregisterClass', kind }) } as MenuEntry] : []),
    ...(custom
      ? [
          {
            label: 'Delete class',
            icon: 'trash',
            danger: true,
            disabled: !canDelete,
            hint: canDelete ? undefined : 'Only unused classes with no subclasses can be deleted.',
            onSelect: () => c.dispatch({ type: 'deleteClass', kind }),
          } as MenuEntry,
        ]
      : []),
  ];
}

/** Right-click on empty viewport space: deploy at that point, view toggles. */
export function viewportMenu(c: Ctx, at: Vec2 | null, opts: { grid: boolean; snap: boolean }): MenuEntry[] {
  const st = activeStage(c.state);
  const pos = at ? { x: opts.snap ? Math.round(at.x * 2) / 2 : at.x, y: opts.snap ? Math.round(at.y * 2) / 2 : at.y } : null;
  return [
    { heading: st.name },
    ...(c.state.play === 'stopped'
      ? [{ label: pos ? `Deploy here (${pos.x}, ${pos.y})` : 'Deploy', icon: 'plus', submenu: deployMenu(c, st.rootId, (k) => (pos && isKindOf(k, 'Node2D') ? { position: pos } : undefined)) } as MenuEntry, 'sep' as const]
      : []),
    act('play.toggle', c, { icon: c.state.play === 'running' ? 'pause' : 'play', label: c.state.play === 'running' ? 'Pause' : 'Play' }),
    act('play.step', c, { icon: 'step' }),
    act('play.stop', c, { icon: 'stop' }),
    'sep',
    act('view.fit', c, { icon: 'fit' }),
    act('view.grid', c, { checked: opts.grid, label: 'Grid' }),
    act('view.snap', c, { checked: opts.snap, label: 'Snap to half tiles' }),
    'sep',
    act('help.shortcuts', c, { icon: 'kernel' }),
  ];
}

/** Right-click anywhere nothing more specific claims. */
export function appMenu(c: Ctx): MenuEntry[] {
  const h = c.state.history;
  return [
    act('edit.undo', c, { icon: 'revert', label: h.past.length ? `Undo ${h.past[h.past.length - 1].label}` : 'Undo' }),
    act('edit.redo', c, { icon: 'loop', label: h.future.length ? `Redo ${h.future[0].label}` : 'Redo' }),
    'sep',
    act('play.toggle', c, { icon: c.state.play === 'running' ? 'pause' : 'play', label: c.state.play === 'running' ? 'Pause' : 'Play' }),
    act('play.step', c, { icon: 'step' }),
    act('play.stop', c, { icon: 'stop' }),
    'sep',
    act('node.deploy', c, { icon: 'plus' }),
    { label: 'New stage', icon: 'stage', onSelect: () => c.dispatch({ type: 'addStage' }) },
    'sep',
    { heading: 'Browser' },
    act('view.scene', c, { checked: c.state.view === 'scene' }),
    act('view.classes', c, { checked: c.state.view === 'classes' }),
    act('view.library', c, { checked: c.state.view === 'library' }),
    'sep',
    act('help.shortcuts', c, { icon: 'kernel' }),
  ];
}
