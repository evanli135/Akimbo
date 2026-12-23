import { cloneBehavior, TEMPLATES, type Behavior } from './contracts';
import { classDefault, dependents, getKind, inheritedDefault, classNameTaken, ensureSynced, inLibrary, libraryKind, registeredKinds, registrationOf, shippedBehaviors, subclasses } from './kinds';
import { CORE, LEGACY_REGISTERED } from './library';
import { makeNode, sampleProject } from './project';
import type { ArtSheet } from './art';
import type { FieldLimit } from './limits';
import type { AnimRule } from './animations';
import type { Appearance, EventDef, EventEdit, FieldDef, FieldValue, Project, SceneNode, Selection, Stage, UserClass } from './types';
import * as extend from './extend';
import { blockAt, paintCell, specialOf } from './terrain';
import { currentProjectId, hasProjectFiles, listProjects, projectId, readProjectFile, setCurrentProject, writeProjectFile } from './projectFiles';

export type NodesView = 'scene' | 'classes' | 'library';
export type NodeTarget = 'instance' | 'global';
export type AppearanceTarget = { type: 'instance' | 'global' | 'stage'; id: string } | { type: 'class'; kind: string };
/** stopped: editing · running: simulating · paused: simulation frozen, can single-step */
export type PlayState = 'stopped' | 'running' | 'paused';

export interface EditorState {
  project: Project;
  stageId: string;
  selection: Selection | null;
  /** Collapsed tree rows (instance ids, or `class:<Kind>`). */
  collapsed: Record<string, boolean>;
  view: NodesView;
  play: PlayState;
  /** Bumped to request one simulation tick while paused. */
  stepNonce: number;
  /** Undo / redo history: project edits only (selection and view changes aren't steps). */
  history: History;
  /** The last edit the model refused, and why (App shows it; `n` re-shows a repeat). */
  refused?: { text: string; n: number };
}

/** What one undo step restores. */
export interface Snapshot {
  project: Project;
  stageId: string;
  selection: Selection | null;
  /** What the step did, for "Undo Delete Player". */
  label: string;
}

export interface History {
  past: Snapshot[];
  future: Snapshot[];
  /** Coalescing key of the last recorded edit and when it happened (dragging a slider is one step). */
  lastKey: string;
  lastAt: number;
}

export type EditorAction =
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'select'; selection: Selection | null }
  | { type: 'toggleExpand'; key: string }
  | { type: 'setView'; view: NodesView }
  | { type: 'setStage'; id: string }
  | { type: 'addStage' }
  | { type: 'removeStage'; id: string }
  | { type: 'renameStage'; id: string; name: string }
  | { type: 'setField'; target: NodeTarget; id: string; key: string; value: FieldValue }
  | { type: 'clearField'; target: NodeTarget; id: string; key: string }
  /** Several fields of one node at once (a paint stroke: cells, palette, position). */
  | { type: 'setFields'; target: NodeTarget; id: string; values: Record<string, FieldValue>; label?: string }
  | { type: 'setClassDefault'; kind: string; key: string; value: FieldValue }
  | { type: 'clearClassDefault'; kind: string; key: string }
  | { type: 'rename'; id: string; name: string; target?: NodeTarget }
  /** Editor look of an instance, global, developer class or stage. `null` clears that part. */
  | { type: 'setAppearance'; target: AppearanceTarget; icon?: string | null; color?: string | null }
  /** A class's default sprite; null inherits its parent's. Only the developer's own classes. */
  | { type: 'setClassSprite'; kind: string; sprite: string | null }
  /** Set (or with null clear) the limit `kind` puts on its number field `key` (model/limits.ts). */
  | { type: 'setLimit'; kind: string; key: string; limit: FieldLimit | null }
  /** Add, change or (null) delete one of the project's own sprite sheets (model/art.ts). */
  | { type: 'setArt'; name: string; sheet: ArtSheet | null; label?: string }
  | { type: 'addNode'; kind: string; parentId: string; values?: Record<string, FieldValue> }
  /** Copy an instance and everything under it, next to the original. */
  | { type: 'duplicateNode'; id: string }
  | { type: 'deleteNode'; id: string }
  | { type: 'addClass'; base: string }
  /** A new block class from one painted cell: its one-off values become the class's, and the cell is repainted with it. */
  | { type: 'blockTypeFromCell'; mapId: string; x: number; y: number; name: string }
  | { type: 'renameClass'; kind: string; name: string }
  | { type: 'deleteClass'; kind: string }
  /** Library → project: register a library class (and its ancestors). */
  | { type: 'registerClass'; kind: string }
  /** Project → library: stop using a library class, dropping this project's changes to it. */
  | { type: 'unregisterClass'; kind: string }
  /** Throw away this project's changes to a library class. */
  | { type: 'resetClass'; kind: string }
  | { type: 'addBehavior'; kind: string; template: string }
  | { type: 'updateBehavior'; kind: string; id: string; patch: Partial<Behavior> }
  | { type: 'deleteBehavior'; kind: string; id: string }
  | { type: 'overrideBehavior'; kind: string; from: Behavior }
  | { type: 'setBehaviorDisabled'; kind: string; name: string; disabled: boolean }
  | { type: 'addField'; kind: string; field: FieldDef }
  | { type: 'updateField'; kind: string; key: string; patch: Partial<FieldDef> }
  | { type: 'removeField'; kind: string; key: string }
  | { type: 'addEvent'; kind: string; event: EventDef }
  | { type: 'updateEvent'; kind: string; name: string; patch: Partial<EventDef> }
  | { type: 'removeEvent'; kind: string; name: string }
  /** Edit a library event's description or extra data (`null` undoes the edits). */
  | { type: 'editEvent'; name: string; edit: EventEdit | null }
  | { type: 'togglePlay' }
  | { type: 'stopPlay' }
  | { type: 'stepTick' }
  /** Open another project (a fresh editor state; undo history starts over). */
  | { type: 'openProject'; project: Project }
  | { type: 'renameProject'; name: string }
  /** A class's animation rules (model/animations.ts); null removes its own, so it inherits again. */
  | { type: 'setAnimations'; kind: string; rules: AnimRule[] | null; label?: string }
  /** Ship status per behavior key ("Player.Jump"), from the lockfile and live ship progress. */
  | { type: 'setShipStatus'; statuses: Record<string, { status: Behavior['status']; report: string[]; code?: string }> };

const SAVE_KEY = 'akimbo.project.v1';

/** Is a library class global (scope inherited, like Game from SYSTEM)? Works before it's registered. */
function globalInLibrary(kind: string): boolean {
  for (let d = libraryKind(kind); d; d = d.extends ? libraryKind(d.extends) : undefined) if (d.scope) return d.scope === 'global';
  return false;
}

/**
 * The project to open: the current project file (the last one open), else the first
 * file there is. A project older editors kept in browser storage becomes a file the
 * first time the app has project files (the storage copy stays, as a backup). Browser
 * storage can be unavailable; then it's the sample.
 */
function loadProject(): Project | null {
  const legacy = loadLegacyProject();
  if (!hasProjectFiles()) return legacy;
  const list = listProjects();
  if (legacy && !list.some((p) => p.id === projectId(legacy)) && !legacyMigrated()) {
    writeProjectFile({ ...legacy, id: projectId(legacy), version: PROJECT_VERSION });
    markLegacyMigrated();
    if (!currentProjectId()) setCurrentProject(projectId(legacy));
    list.push({ id: projectId(legacy), name: legacy.name, updated: 0 });
  }
  const id = currentProjectId();
  const pick = list.find((p) => p.id === id) ?? list[0];
  if (!pick) return null;
  const p = readProjectFile(pick.id) ?? (legacy && projectId(legacy) === pick.id ? legacy : null);
  return p && Array.isArray(p.stages) && p.stages.length && p.behaviors ? migrate({ ...p, id: pick.id }) : null;
}

const MIGRATED_KEY = 'akimbo.project.v1.migrated';
function legacyMigrated(): boolean {
  try {
    return localStorage.getItem(MIGRATED_KEY) === '1';
  } catch {
    return true;
  }
}
function markLegacyMigrated(): void {
  try {
    localStorage.setItem(MIGRATED_KEY, '1');
  } catch {
    /* it will be offered again: harmless, the file already exists then */
  }
}

/** The one project older editors saved in browser storage, if any. */
function loadLegacyProject(): Project | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const p = raw ? (JSON.parse(raw) as Project) : null;
    return p && Array.isArray(p.stages) && p.stages.length && p.behaviors ? migrate(p) : null;
  } catch {
    return null;
  }
}

/**
 * Bring an older saved project up to date. v2: combat moved into the kernel
 * (ENGINE.md, "Combat"), so the old Enemy.Contact / Player.Hurt contracts and
 * Enemy's `damage` field are gone.
 */
/** Bring a project saved in an older format up to date (no-op when it's current). */
export function migrate(p: Project & { version?: number }): Project {
  if ((p.version ?? 1) < 2) {
    p.behaviors.Enemy = (p.behaviors.Enemy ?? []).filter((b) => b.name !== 'Contact');
    p.behaviors.Player = (p.behaviors.Player ?? []).filter((b) => b.name !== 'Hurt');
    for (const st of p.stages) for (const n of Object.values(st.nodes)) delete n.values.damage;
    for (const d of Object.values(p.classDefaults ?? {})) delete d.damage;
    // The new `attack` input, for projects that customised their key bindings.
    for (const g of Object.values(p.globals ?? {})) {
      const b = g.values.bindings as Record<string, string[]> | undefined;
      if (g.kind === 'Keyboard' && b && !b.attack) b.attack = ['X', 'J'];
    }
  }
  // v3: the library. Older projects used every class Akimbo had then.
  if ((p.version ?? 1) < 3 && !p.registered) p.registered = [...LEGACY_REGISTERED];
  // v4: Directories. A plain Node2D holding other nodes was being used as a folder; now it is one.
  // v5: the folder class was briefly called Group.
  if ((p.version ?? 1) < 5) {
    for (const st of p.stages)
      for (const n of Object.values(st.nodes)) {
        if ((n.kind as string) === 'Group') n.kind = 'Directory';
        else if ((p.version ?? 1) < 4 && n.kind === 'Node2D' && n.parent !== null && n.children.length > 0) n.kind = 'Directory';
      }
    p.registered = p.registered?.map((k) => (k === 'Group' ? 'Directory' : k));
  }
  // v6: Goal.Complete's pickup requirement moved into its trigger's condition, where the
  // kernel checks it (the old contract gave the code no way to see the pickups, so a Goal
  // with `require_all` never finished). Only the untouched library version is updated.
  if ((p.version ?? 1) < 6) {
    for (const b of p.behaviors.Goal ?? []) {
      const t = b.trigger as { kind: string; target?: string; where?: string };
      if (b.name === 'Complete' && t.kind === 'touch' && t.target === 'Player' && !t.where?.trim() && b.intent === 'Finish the stage, if the pickup requirement is met.') {
        t.where = 'not require_all or all_collected';
        b.intent = 'Finish the stage.';
      }
    }
  }
  p.version = PROJECT_VERSION;
  return p;
}

const PROJECT_VERSION = 6;

export function saveProject(project: Project): void {
  if (hasProjectFiles()) {
    const p = { ...project, id: projectId(project), version: PROJECT_VERSION };
    writeProjectFile(p);
    setCurrentProject(p.id);
    return;
  }
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ ...project, version: PROJECT_VERSION }));
  } catch {
    /* storage full or unavailable: the session still works */
  }
}

export function forgetProject(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* ignore */
  }
}

export function initialState(open?: Project): EditorState {
  const project = open ?? loadProject() ?? sampleProject();
  const stage = project.stages[0];
  const player = Object.values(stage.nodes).find((n) => n.kind === 'Player');
  return {
    project,
    stageId: stage.id,
    selection: player ? { type: 'instance', id: player.id } : null,
    collapsed: {},
    view: 'scene',
    play: 'stopped',
    stepNonce: 0,
    history: { past: [], future: [], lastKey: '', lastAt: 0 },
  };
}

export function activeStage(s: EditorState): Stage {
  return s.project.stages.find((st) => st.id === s.stageId) ?? s.project.stages[0];
}

/** The selected instance or global node, if the selection is one. */
export function selectedNode(s: EditorState): SceneNode | null {
  const sel = s.selection;
  if (!sel) return null;
  if (sel.type === 'instance') return activeStage(s).nodes[sel.id] ?? null;
  if (sel.type === 'global') return s.project.globals[sel.id] ?? null;
  return null;
}

/** Every instance of exactly `kind`, across all stages. */
/** A class name keeps only letters, digits and `_` ("King Slime" → KingSlime). */
export const cleanClassName = (raw: string) => raw.replace(/[^A-Za-z0-9_]/g, '');

/** Why the class `kind` can't be renamed to `raw`, or null if it can. */
export function classNameProblem(project: Project, kind: string, raw: string): string | null {
  const name = cleanClassName(raw);
  if (!name) return 'A class name needs at least one letter or digit.';
  if (name === kind) return null;
  if (!project.classes.some((c) => c.kind === kind)) return `${kind} is built in, so it can't be renamed.`;
  if (inLibrary(name)) return `${name} is a library class. Pick another name.`;
  if (classNameTaken(project, name)) return `There's already a class called ${name}.`;
  return null;
}

export function instancesOf(project: Project, kind: string): { stage: Stage; node: SceneNode }[] {
  const out: { stage: Stage; node: SceneNode }[] = [];
  for (const stage of project.stages) for (const node of Object.values(stage.nodes)) if (node.kind === kind) out.push({ stage, node });
  return out;
}

// ── helpers ──────────────────────────────────────────────────────────────────

function withProject(s: EditorState, project: Project): EditorState {
  return { ...s, project };
}

function updateStage(s: EditorState, fn: (st: Stage) => Stage): EditorState {
  return withProject(s, { ...s.project, stages: s.project.stages.map((st) => (st.id === s.stageId ? fn(st) : st)) });
}

function patchNode(s: EditorState, target: NodeTarget, id: string, patch: (n: SceneNode) => SceneNode): EditorState {
  if (target === 'global') {
    const g = s.project.globals[id];
    return withProject(s, { ...s.project, globals: { ...s.project.globals, [id]: patch(g) } });
  }
  return updateStage(s, (st) => ({ ...st, nodes: { ...st.nodes, [id]: patch(st.nodes[id]) } }));
}

const same = (a: FieldValue | undefined, b: FieldValue | undefined) => JSON.stringify(a) === JSON.stringify(b);

function omit<T extends Record<string, unknown>>(obj: T, key: string): T {
  const { [key]: _, ...rest } = obj;
  return rest as T;
}

function uniqueClassName(project: Project, base: string): string {
  const stem = `My${base}`;
  let name = stem;
  let i = 2;
  while (classNameTaken(project, name) || inLibrary(name)) name = `${stem}${i++}`;
  return name;
}

/** Has this project changed a library class (defaults, added fields or events, behaviors)? */
export function isCustomized(project: Project, kind: string): boolean {
  if (Object.keys(project.classDefaults[kind] ?? {}).length) return true;
  const ext = project.extensions?.[kind];
  if (ext && ((ext.fields?.length ?? 0) > 0 || (ext.events?.length ?? 0) > 0)) return true;
  if ((project.disabledBehaviors[kind] ?? []).length) return true;
  const shipped = shippedBehaviors(kind);
  const own = project.behaviors[kind] ?? [];
  const sig = (b: Behavior) => JSON.stringify({ n: b.name, t: b.trigger, i: b.intent, r: b.rules.map((x) => [x.type, x.params]), c: b.checks.map((x) => [x.type, x.params]), g: (b.goals ?? []).map((x) => [x.type, x.params]) });
  return own.length !== shipped.length || own.some((b, i) => sig(b) !== sig(shipped[i]));
}

/**
 * Why a library class can't leave the project, or null if it can: core classes
 * stay, and so does anything with instances or registered subclasses.
 */
export function unregisterBlocker(project: Project, kind: string): string | null {
  if (CORE.includes(kind)) return 'Core classes are part of every project.';
  const registered = registeredKinds(project);
  if (!registered.has(kind)) return 'Not registered.';
  const n = instancesOf(project, kind).length;
  if (n > 0) return `${n} instance${n === 1 ? '' : 's'} deployed. Delete them first.`;
  const kids = dependents(project, kind).concat(project.classes.filter((c) => c.extends === kind).map((c) => c.kind));
  if (kids.length) return `${kids.join(', ')} need${kids.length === 1 ? 's' : ''} it.`;
  return null;
}

/** A project's data for one class, reset to what the library ships. */
function resetLibraryClass(p: Project, kind: string, keepBehaviors: boolean): Project {
  const ext = { ...(p.extensions ?? {}) };
  delete ext[kind];
  return {
    ...p,
    extensions: ext,
    classDefaults: omit(p.classDefaults, kind),
    disabledBehaviors: omit(p.disabledBehaviors, kind),
    behaviors: keepBehaviors ? { ...p.behaviors, [kind]: shippedBehaviors(kind) } : omit(p.behaviors, kind),
  };
}

// ── reducer ──────────────────────────────────────────────────────────────────

// ── undo / redo ──────────────────────────────────────────────────────────────

const HISTORY_LIMIT = 200;
/** Edits to the same field closer together than this are one undo step. */
const COALESCE_MS = 700;

/** Edits that aren't the developer's (ship status syncing in from the lockfile). */
const UNRECORDED = new Set<EditorAction['type']>(['setShipStatus']);

/** A short name for an edit, shown as "Undo <label>". */
function describe(s: EditorState, a: EditorAction): string {
  const node = 'id' in a && typeof a.id === 'string' ? activeStage(s).nodes[a.id] : undefined;
  switch (a.type) {
    case 'deleteNode':
      return `Delete ${node?.name ?? 'node'}`;
    case 'duplicateNode':
      return `Duplicate ${node?.name ?? 'node'}`;
    case 'addNode':
      return `Deploy ${a.kind}`;
    case 'setClassSprite':
      return `Sprite of ${a.kind}`;
    case 'setArt':
      return a.label ?? (a.sheet ? `Edit art ${a.name}` : `Delete art ${a.name}`);
    case 'setAnimations':
      return a.label ?? `Animation rules of ${a.kind}`;
    case 'setLimit':
      return a.limit ? `Limit ${a.kind}.${a.key}` : `Remove limit on ${a.kind}.${a.key}`;
    case 'setField':
    case 'clearField':
      return `Edit ${a.key}`;
    case 'setFields':
      return a.label ?? 'Edit';
    case 'setClassDefault':
    case 'clearClassDefault':
      return `Edit ${a.kind}.${a.key}`;
    case 'rename':
    case 'renameClass':
    case 'renameStage':
      return 'Rename';
    case 'removeStage':
      return 'Remove stage';
    case 'addStage':
      return 'New stage';
    default:
      return a.type.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase());
  }
}

/** Same field of the same thing: consecutive edits merge into one step. */
function coalesceKey(a: EditorAction): string {
  if (a.type === 'setField' || a.type === 'clearField') return `field:${a.target}:${a.id}:${a.key}`;
  if (a.type === 'setFields') return `fields:${a.target}:${a.id}:${a.label ?? ''}`;
  if (a.type === 'setClassDefault' || a.type === 'clearClassDefault') return `default:${a.kind}:${a.key}`;
  if (a.type === 'updateBehavior') return `behavior:${a.kind}:${a.id}:${Object.keys(a.patch).sort().join(',')}`;
  return '';
}

const snap = (s: EditorState, label: string): Snapshot => ({ project: s.project, stageId: s.stageId, selection: s.selection, label });

function restore(s: EditorState, to: Snapshot, history: History): EditorState {
  const stageId = to.project.stages.some((st) => st.id === to.stageId) ? to.stageId : to.project.stages[0].id;
  return { ...s, project: to.project, stageId, selection: to.selection, history: { ...history, lastKey: '', lastAt: 0 } };
}

/** The editor reducer, with every project edit recorded for undo. */
export function reducer(s: EditorState, a: EditorAction): EditorState {
  // Every check below reads the class registry: make sure it describes this project,
  // not whichever snapshot something else synced it to last.
  ensureSynced(s.project);
  const h = s.history;
  // Another project: a fresh state, with no undo back into the one before.
  if (a.type === 'openProject') return initialState(a.project);
  if (a.type === 'undo') {
    const prev = h.past[h.past.length - 1];
    if (!prev || s.play !== 'stopped') return s;
    return restore(s, prev, { ...h, past: h.past.slice(0, -1), future: [snap(s, prev.label), ...h.future] });
  }
  if (a.type === 'redo') {
    const next = h.future[0];
    if (!next || s.play !== 'stopped') return s;
    return restore(s, next, { ...h, past: [...h.past, snap(s, next.label)], future: h.future.slice(1) });
  }
  const out = edit(s, a);
  if (out.project === s.project || UNRECORDED.has(a.type)) return out;
  const key = coalesceKey(a);
  const now = Date.now();
  if (key && key === h.lastKey && now - h.lastAt < COALESCE_MS) return { ...out, history: { ...h, future: [], lastAt: now } };
  return { ...out, history: { past: [...h.past, snap(s, describe(s, a))].slice(-HISTORY_LIMIT), future: [], lastKey: key, lastAt: now } };
}

function edit(s: EditorState, a: Exclude<EditorAction, { type: 'undo' } | { type: 'redo' } | { type: 'openProject' }>): EditorState {
  switch (a.type) {
    case 'select':
      return { ...s, selection: a.selection };
    case 'toggleExpand':
      return { ...s, collapsed: { ...s.collapsed, [a.key]: !s.collapsed[a.key] } };
    case 'setView':
      return { ...s, view: a.view };
    case 'setStage': {
      const st = s.project.stages.find((x) => x.id === a.id)!;
      const keep = s.selection && s.selection.type !== 'instance';
      return { ...s, stageId: a.id, selection: keep ? s.selection : { type: 'instance', id: st.rootId } };
    }
    case 'addStage': {
      const names = new Set(s.project.stages.map((st) => st.name));
      let n = s.project.stages.length + 1;
      while (names.has(`Stage ${n}`)) n++;
      const root = makeNode('Stage', 'Stage', null);
      let id = `stage-${Date.now().toString(36)}`;
      while (s.project.stages.some((st) => st.id === id)) id += 'x';
      const stage: Stage = { id, name: `Stage ${n}`, rootId: root.id, nodes: { [root.id]: root } };
      return { ...withProject(s, { ...s.project, stages: [...s.project.stages, stage] }), stageId: stage.id, selection: { type: 'instance', id: root.id } };
    }

    case 'removeStage': {
      const stages = s.project.stages;
      const i = stages.findIndex((st) => st.id === a.id);
      if (i < 0 || stages.length <= 1) return s; // a project always has a stage
      const rest = stages.filter((st) => st.id !== a.id);
      // Anything that pointed at the removed stage (a Goal's next_stage) now points nowhere.
      const unlink = (values: Record<string, FieldValue>) => (Object.values(values).includes(a.id) ? Object.fromEntries(Object.entries(values).filter(([, v]) => v !== a.id)) : values);
      const unlinkNodes = (nodes: Record<string, SceneNode>) => Object.fromEntries(Object.entries(nodes).map(([k, n]) => [k, { ...n, values: unlink(n.values) }]));
      const project: Project = {
        ...s.project,
        stages: rest.map((st) => ({ ...st, nodes: unlinkNodes(st.nodes) })),
        globals: unlinkNodes(s.project.globals),
        classDefaults: Object.fromEntries(Object.entries(s.project.classDefaults).map(([k, v]) => [k, unlink(v)])),
      };
      if (s.stageId !== a.id) return withProject(s, project);
      const next = rest[Math.min(i, rest.length - 1)];
      return { ...withProject(s, project), stageId: next.id, selection: { type: 'instance', id: next.rootId }, play: 'stopped' };
    }
    case 'renameStage': {
      const name = a.name.trim();
      if (!name || s.project.stages.some((st) => st.id !== a.id && st.name === name)) return s;
      return withProject(s, { ...s.project, stages: s.project.stages.map((st) => (st.id === a.id ? { ...st, name } : st)) });
    }

    // A value equal to the one it would inherit isn't stored: an unmarked field always follows its class,
    // so a later class edit reaches it (instead of a hidden copy pinning the old value).
    case 'setField':
      return patchNode(s, a.target, a.id, (n) => ({ ...n, values: same(a.value, classDefault(n.kind, a.key, s.project.classDefaults)) ? omit(n.values, a.key) : { ...n.values, [a.key]: a.value } }));
    case 'clearField':
      return patchNode(s, a.target, a.id, (n) => ({ ...n, values: omit(n.values, a.key) }));
    case 'setFields':
      return patchNode(s, a.target, a.id, (n) => {
        const values = { ...n.values, ...a.values };
        for (const k of Object.keys(a.values)) if (same(values[k], classDefault(n.kind, k, s.project.classDefaults))) delete values[k];
        return { ...n, values };
      });

    case 'setClassDefault': {
      // Same rule one level up: a subclass value equal to its parent's follows the parent.
      const cd = s.project.classDefaults;
      const mine = same(a.value, inheritedDefault(a.kind, a.key, cd)) ? omit(cd[a.kind] ?? {}, a.key) : { ...cd[a.kind], [a.key]: a.value };
      return withProject(s, { ...s.project, classDefaults: { ...cd, [a.kind]: mine } });
    }
    case 'clearClassDefault': {
      const cd = s.project.classDefaults;
      return withProject(s, { ...s.project, classDefaults: { ...cd, [a.kind]: omit(cd[a.kind] ?? {}, a.key) } });
    }

    case 'rename':
      return patchNode(s, a.target ?? 'instance', a.id, (n) => ({ ...n, name: a.name }));

    case 'setAppearance': {
      const merge = (cur: Appearance | undefined): Appearance | undefined => {
        const next: Appearance = { ...cur };
        if (a.icon !== undefined) a.icon === null ? delete next.icon : (next.icon = a.icon);
        if (a.color !== undefined) a.color === null ? delete next.color : (next.color = a.color);
        return next.icon || next.color ? next : undefined;
      };
      const t = a.target;
      if (t.type === 'instance' || t.type === 'global') return patchNode(s, t.type, t.id, (n) => ({ ...n, appearance: merge(n.appearance) }));
      if (t.type === 'stage') return withProject(s, { ...s.project, stages: s.project.stages.map((st) => (st.id === t.id ? { ...st, appearance: merge(st.appearance) } : st)) });
      if (t.type !== 'class') return s;
      // Library classes keep their look; only the developer's own classes change.
      const kind = t.kind;
      if (!s.project.classes.some((c) => c.kind === kind)) return s;
      return withProject(s, { ...s.project, classes: s.project.classes.map((c) => (c.kind === kind ? { ...c, appearance: merge(c.appearance) } : c)) });
    }

    case 'setAnimations': {
      const animations = { ...(s.project.animations ?? {}) };
      if (a.rules) animations[a.kind] = a.rules.map((r) => ({ clip: r.clip.trim(), when: r.when.trim() })).filter((r) => r.clip);
      else delete animations[a.kind];
      return withProject(s, { ...s.project, animations });
    }
    case 'setLimit': {
      const of = { ...(s.project.limits?.[a.kind] ?? {}) };
      const min = a.limit?.min?.trim();
      const max = a.limit?.max?.trim();
      if (min || max) of[a.key] = { ...(min ? { min } : {}), ...(max ? { max } : {}) };
      else delete of[a.key];
      const limits = { ...(s.project.limits ?? {}), [a.kind]: of };
      if (!Object.keys(of).length) delete limits[a.kind];
      return withProject(s, { ...s.project, limits });
    }

    case 'setArt': {
      const art = { ...(s.project.art ?? {}) };
      if (a.sheet) art[a.name] = a.sheet;
      else delete art[a.name];
      return withProject(s, { ...s.project, art });
    }

    case 'setClassSprite': {
      if (!s.project.classes.some((c) => c.kind === a.kind)) return s;
      const set = (c: UserClass): UserClass => {
        const { sprite: _, ...rest } = c;
        return a.sprite ? { ...rest, sprite: a.sprite } : rest;
      };
      return withProject(s, { ...s.project, classes: s.project.classes.map((c) => (c.kind === a.kind ? set(c) : c)) });
    }

    case 'addNode': {
      const node = makeNode(a.kind, getKind(a.kind).label, a.parentId, a.values ?? {});
      const next = updateStage(s, (st) => {
        const parent = st.nodes[a.parentId];
        return { ...st, nodes: { ...st.nodes, [a.parentId]: { ...parent, children: [...parent.children, node.id] }, [node.id]: node } };
      });
      return { ...next, selection: { type: 'instance', id: node.id }, collapsed: { ...next.collapsed, [a.parentId]: false } };
    }
    case 'duplicateNode': {
      const st = activeStage(s);
      const src = st.nodes[a.id];
      if (!src || src.parent === null) return s;
      const added: Record<string, SceneNode> = {};
      const copy = (id: string, parent: string, name?: string): string => {
        const n = st.nodes[id];
        const made = makeNode(n.kind, name ?? n.name, parent, structuredClone(n.values));
        added[made.id] = made;
        made.children = n.children.map((c) => copy(c, made.id));
        return made.id;
      };
      const names = new Set(Object.values(st.nodes).map((n) => n.name));
      const stem = src.name.replace(/ \d+$/, '');
      let i = 2;
      while (names.has(`${stem} ${i}`)) i++;
      const rootId = copy(src.id, src.parent, `${stem} ${i}`);
      const next = updateStage(s, (stage) => {
        const parent = stage.nodes[src.parent!];
        const kids = [...parent.children];
        kids.splice(kids.indexOf(src.id) + 1, 0, rootId);
        return { ...stage, nodes: { ...stage.nodes, ...added, [parent.id]: { ...parent, children: kids } } };
      });
      return { ...next, selection: { type: 'instance', id: rootId } };
    }
    case 'deleteNode': {
      const st = activeStage(s);
      const target = st.nodes[a.id];
      if (!target || target.parent === null) return s;
      const doomed = new Set<string>();
      const collect = (id: string) => {
        doomed.add(id);
        st.nodes[id].children.forEach(collect);
      };
      collect(a.id);
      const next = updateStage(s, (stage) => {
        const nodes = { ...stage.nodes };
        doomed.forEach((id) => delete nodes[id]);
        const parent = nodes[target.parent!];
        nodes[parent.id] = { ...parent, children: parent.children.filter((c) => c !== a.id) };
        return { ...stage, nodes };
      });
      return { ...next, selection: { type: 'instance', id: target.parent } };
    }

    case 'addClass': {
      const kind = uniqueClassName(s.project, a.base);
      const cls = { kind, extends: a.base, description: `A custom ${getKind(a.base).label}.` };
      return {
        ...withProject(s, { ...s.project, classes: [...s.project.classes, cls] }),
        selection: { type: 'class', kind },
        view: 'classes',
        collapsed: { ...s.collapsed, [`class:${a.base}`]: false },
      };
    }
    case 'blockTypeFromCell': {
      const map = activeStage(s).nodes[a.mapId];
      const base = map && blockAt(map, a.x, a.y);
      if (!map || !base) return s;
      const wanted = a.name.replace(/[^A-Za-z0-9_]/g, '');
      const kind = wanted && /^[A-Za-z]/.test(wanted) && !classNameTaken(s.project, wanted) && !inLibrary(wanted) ? wanted : uniqueClassName(s.project, base);
      const key = `${a.x},${a.y}`;
      const own = specialOf(map)[key] ?? {};
      const cls = { kind, extends: base, description: `A kind of ${getKind(base).label}.` };
      let next = withProject(s, {
        ...s.project,
        classes: [...s.project.classes, cls],
        classDefaults: Object.keys(own).length ? { ...s.project.classDefaults, [kind]: { ...own } } : s.project.classDefaults,
      });
      const painted = paintCell(map, a.x, a.y, kind);
      if (painted) {
        const special = { ...((painted.special as Record<string, unknown>) ?? specialOf(map)) };
        delete special[key];
        next = patchNode(next, 'instance', map.id, (n) => ({ ...n, values: { ...n.values, ...painted, special: special as SceneNode['values'][string] } }));
      }
      return { ...next, selection: { type: 'cell', id: map.id, x: a.x, y: a.y } };
    }
    case 'renameClass': {
      const name = cleanClassName(a.name);
      if (name === a.kind) return s;
      const problem = classNameProblem(s.project, a.kind, name);
      if (problem) return { ...s, refused: { text: problem, n: (s.refused?.n ?? 0) + 1 } };
      const project = extend.renameClass(s.project, a.kind, name);
      return { ...withProject(s, project), selection: { type: 'class', kind: name } };
    }
    case 'deleteClass': {
      const p = s.project;
      if (instancesOf(p, a.kind).length > 0 || subclasses(a.kind).length > 0) return s;
      const cls = p.classes.find((c) => c.kind === a.kind);
      if (!cls) return s;
      return {
        ...withProject(s, {
          ...p,
          classes: p.classes.filter((c) => c.kind !== a.kind),
          classDefaults: omit(p.classDefaults, a.kind),
          behaviors: omit(p.behaviors, a.kind),
          disabledBehaviors: omit(p.disabledBehaviors, a.kind),
        }),
        selection: { type: 'class', kind: cls.extends },
      };
    }

    case 'registerClass': {
      const p = s.project;
      const adding = registrationOf(p, a.kind);
      if (!adding.length || p.classes.some((c) => adding.includes(c.kind))) return s;
      const behaviors = { ...p.behaviors };
      for (const k of adding) if (!behaviors[k]) behaviors[k] = shippedBehaviors(k);
      const registered = [...(p.registered ?? LEGACY_REGISTERED), ...adding];
      // A global class gets its one instance now (Game, Save): globals live outside every stage.
      const globals = { ...p.globals };
      for (const k of adding) {
        const d = libraryKind(k);
        if (!d || d.abstract || !globalInLibrary(k) || Object.values(globals).some((g) => g.kind === k)) continue;
        const node = makeNode(k, d.label, null);
        globals[node.id] = node;
      }
      return { ...withProject(s, { ...p, registered, behaviors, globals }), selection: { type: 'class', kind: a.kind } };
    }
    case 'unregisterClass': {
      const p = s.project;
      if (unregisterBlocker(p, a.kind)) return s;
      const next = resetLibraryClass(p, a.kind, false);
      next.registered = (p.registered ?? LEGACY_REGISTERED).filter((k) => k !== a.kind);
      next.globals = Object.fromEntries(Object.entries(next.globals).filter(([, g]) => g.kind !== a.kind));
      const sel = s.selection?.type === 'class' && s.selection.kind === a.kind ? null : s.selection;
      return { ...withProject(s, next), selection: sel };
    }
    case 'resetClass': {
      if (!libraryKind(a.kind) || !registeredKinds(s.project).has(a.kind)) return s;
      return withProject(s, resetLibraryClass(s.project, a.kind, true));
    }

    case 'addBehavior': {
      const t = TEMPLATES.find((x) => x.id === a.template) ?? TEMPLATES[0];
      const p = s.project;
      const existing = new Set((p.behaviors[a.kind] ?? []).map((b) => b.name));
      const made = t.make();
      let name = made.name;
      for (let i = 2; existing.has(name); i++) name = `${made.name}${i}`;
      // New behaviors start as drafts: nothing runs or checks them until they're published.
      const b = { ...made, name, draft: true };
      return withProject(s, { ...p, behaviors: { ...p.behaviors, [a.kind]: [...(p.behaviors[a.kind] ?? []), b] } });
    }
    case 'updateBehavior': {
      const p = s.project;
      // Any contract change invalidates the shipped code.
      const list = (p.behaviors[a.kind] ?? []).map((b) => (b.id === a.id ? { ...b, ...a.patch, status: 'unshipped' as const, score: undefined } : b));
      return withProject(s, { ...p, behaviors: { ...p.behaviors, [a.kind]: list } });
    }
    case 'deleteBehavior': {
      const p = s.project;
      return withProject(s, { ...p, behaviors: { ...p.behaviors, [a.kind]: (p.behaviors[a.kind] ?? []).filter((b) => b.id !== a.id) } });
    }
    case 'overrideBehavior': {
      const p = s.project;
      const copy = cloneBehavior(a.from);
      return withProject(s, { ...p, behaviors: { ...p.behaviors, [a.kind]: [...(p.behaviors[a.kind] ?? []), copy] } });
    }
    case 'setBehaviorDisabled': {
      const p = s.project;
      const cur = new Set(p.disabledBehaviors[a.kind] ?? []);
      if (a.disabled) cur.add(a.name);
      else cur.delete(a.name);
      return withProject(s, { ...p, disabledBehaviors: { ...p.disabledBehaviors, [a.kind]: [...cur] } });
    }

    // Fields and events on the developer's own classes (extend.ts). The UI checks
    // names first; anything that still fails leaves the state as it was.
    case 'addField':
    case 'updateField':
    case 'removeField':
    case 'addEvent':
    case 'updateEvent':
    case 'removeEvent':
    case 'editEvent': {
      try {
        const p = s.project;
        const next =
          a.type === 'addField'
            ? extend.addField(p, a.kind, a.field)
            : a.type === 'updateField'
              ? extend.updateField(p, a.kind, a.key, a.patch)
              : a.type === 'removeField'
                ? extend.removeField(p, a.kind, a.key)
                : a.type === 'addEvent'
                  ? extend.addEvent(p, a.kind, a.event)
                  : a.type === 'updateEvent'
                    ? extend.updateEvent(p, a.kind, a.name, a.patch)
                    : a.type === 'editEvent'
                      ? extend.editEvent(p, a.name, a.edit)
                      : extend.removeEvent(p, a.kind, a.name);
        return withProject(s, next);
      } catch (e) {
        // Never fail silently: the reason is shown to the developer.
        console.warn(e);
        return { ...s, refused: { text: e instanceof Error ? e.message : String(e), n: (s.refused?.n ?? 0) + 1 } };
      }
    }
    case 'togglePlay':
      return { ...s, play: s.play === 'running' ? 'paused' : 'running' };
    case 'stopPlay':
      return { ...s, play: 'stopped' };
    case 'setShipStatus': {
      let changed = false;
      const behaviors = Object.fromEntries(
        Object.entries(s.project.behaviors).map(([kind, list]) => [
          kind,
          list.map((b) => {
            const next = a.statuses[`${kind}.${b.name}`];
            if (!next || (next.status === b.status && next.code === b.verifiedCode && (next.report ?? []).join('\n') === (b.report ?? []).join('\n') && b.score === undefined)) return b;
            changed = true;
            return { ...b, status: next.status, report: next.report, verifiedCode: next.code, score: undefined };
          }),
        ]),
      );
      return changed ? { ...s, project: { ...s.project, behaviors } } : s;
    }
    case 'stepTick':
      return { ...s, play: 'paused', stepNonce: s.stepNonce + 1 };
    case 'renameProject': {
      const name = a.name.trim();
      return name ? withProject(s, { ...s.project, id: projectId(s.project), name }) : s;
    }
  }
}
