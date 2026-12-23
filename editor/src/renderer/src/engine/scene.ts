// Project → resolved scene JSON for the kernel (format: ENGINE.md, "Scene JSON").
// Instances get their class defaults merged in; behaviors carry the parts of
// their contract the kernel enforces at runtime.

import { contractHash, ruleList, sendList, spawnList, type Behavior, type ContractItem } from '../model/contracts';
import { hiddenLayers } from './scenery';
import { eventCatalog } from '../model/events';
import { parseExpr, type Expr } from '../model/script/expr';
import { allFields, classDefault, effectiveBehaviors, getKind, hasKind, isKindOf, kindChain } from '../model/kinds';
import type { Bindings, FieldValue, Palette, Project, SceneNode, SpecialCells, Stage, Vec2 } from '../model/types';
import { BLOCK_CHARS } from '../model/terrain';
import { TILESETS } from '../components/pixelart';
import { limitsOf } from '../model/limits';
import { animRulesOf } from '../model/animations';

type J = unknown;

function resolve(node: SceneNode, key: string, fallback: FieldValue): FieldValue {
  return node.values[key] ?? classDefault(node.kind, key) ?? fallback;
}

/** The sprite a class draws in the game: its art, or none for classes whose icon is editor-only (`noArt`). */
const gameSprite = (kind: string): string | null => (getKind(kind).noArt ? null : getKind(kind).icon);

function fieldsOf(node: SceneNode, stage: Stage): Record<string, J> {
  const out: Record<string, J> = {};
  for (const f of allFields(node.kind)) {
    const v = resolve(node, f.key, f.default);
    switch (f.type) {
      case 'vec2': {
        const p = v as Vec2;
        out[f.key] = [p.x, p.y];
        break;
      }
      case 'nodeRef':
        if (v && stage.nodes[v as string]) out[f.key] = { ref: v };
        break;
      // Tagged, so a two-item list isn't read as a vec2.
      case 'textList':
        out[f.key] = { list: (Array.isArray(v) ? v : []).map(String) };
        break;
      case 'numberList':
        out[f.key] = { list: (Array.isArray(v) ? v : []).map(Number).filter(Number.isFinite) };
        break;
      case 'bindings':
      case 'tilegrid':
        break;
      default:
        out[f.key] = v;
    }
  }
  return out;
}

/** The tree for a condition or bound, or undefined if it doesn't parse (validation reports that). */
function tree(src: unknown): Expr | undefined {
  try {
    return parseExpr(String(src ?? ''));
  } catch {
    return undefined;
  }
}

const CHECK_WHEN: Record<string, string> = { always: 'always', on: 'on', after: 'after' };

/** Checkpoints the kernel evaluates live (SCRIPT.md, ENGINE.md "Checkpoints"). */
function checksOf(items: ContractItem[]): J[] {
  return items.flatMap((c) => {
    const expr = tree(c.params.expr);
    const when = CHECK_WHEN[c.type];
    if (!expr || !when) return [];
    return [{ when, event: c.type === 'on' ? String(c.params.event ?? '') : undefined, text: String(c.params.expr), expr }];
  });
}

/** A class's field limits as the kernel enforces them (ENGINE.md, "Field limits"). */
/** A class's animation rules (model/animations.ts): the kernel plays the first clip whose condition holds. */
function animateJson(kind: string): J[] {
  return animRulesOf(kindChain(kind).map((d) => d.kind)).rules.map((r) => ({ clip: r.clip, when: r.when, when_expr: r.when ? (tree(r.when) ?? null) : null }));
}

function limitsJson(kind: string): J[] {
  return Object.entries(limitsOf(kindChain(kind).map((d) => d.kind))).map(([field, l]) => ({
    field,
    min: l.min ?? '',
    max: l.max ?? '',
    min_expr: l.min ? (tree(l.min) ?? null) : null,
    max_expr: l.max ? (tree(l.max) ?? null) : null,
  }));
}

function behaviorsOf(kind: string): J[] {
  return effectiveBehaviors(kind).map(({ behavior: b, owner }) => ({
    key: `${owner}.${b.name}`,
    trigger: b.trigger.where?.trim() ? { ...b.trigger, where: b.trigger.where, where_expr: tree(b.trigger.where) ?? null } : b.trigger,
    reads: ruleList(b, 'reads'),
    writes: ruleList(b, 'writes'),
    emits: ruleList(b, 'emits'),
    spawns: spawnList(b),
    wraps: ruleList(b, 'wraps'),
    sends: sendList(b),
    unpausable: b.rules.some((r) => r.type === 'unpausable'),
    // Range, Minimum and Maximum are all clamps; a missing bound is open on that side.
    clamps: b.rules
      .filter((r) => r.type === 'clamp' || r.type === 'floor' || r.type === 'ceiling')
      .map((r) => ({ field: String(r.params.field ?? ''), min: String(r.params.min ?? ''), max: String(r.params.max ?? ''), min_expr: tree(r.params.min) ?? null, max_expr: tree(r.params.max) ?? null })),
    rates: b.rules.filter((r) => r.type === 'rate').map((r) => ({ field: String(r.params.field ?? ''), amount: String(r.params.amount ?? ''), amount_expr: tree(r.params.amount) ?? null })),
    ...limits(b),
    checks: checksOf(b.checks),
    // `before running, remember prev_health as health`: noted just before the run lands.
    remembers: b.checks.filter((c) => c.type === 'remember').map((c) => ({ name: String(c.params.name ?? ''), expr: String(c.params.expr ?? ''), expr_expr: tree(c.params.expr) ?? null })),
    contract: contractHash(b),
    verified_code: b.status === 'verified' ? (b.verifiedCode ?? null) : null,
  }));
}

/**
 * Every rule type the editor offers, and how it reaches the kernel. Rules are
 * boundaries the engine enforces itself, so a rule type with no entry here
 * would be a promise the engine doesn't keep: test/invariants.test.ts fails
 * if one is missing.
 */
export const RULE_ENFORCEMENT: Record<string, string> = {
  reads: 'scene `reads` → Ctx refuses undeclared reads (fault)',
  writes: 'scene `writes` → Out refuses undeclared writes (fault); one writer per field (load check)',
  emits: 'scene `emits` → Out refuses undeclared events (fault)',
  sends: 'scene `sends` → the kernel refuses the event sent to anyone else (fault), and delivers it to them when it is sent to no one',
  wraps: 'scene `wraps` → Out refuses a `Wrap` request for any other class (fault); the node can only become a form the editor exported for it',
  spawns: 'scene `spawns` → Out refuses undeclared spawns (fault); the pool size caps how many are out at once',
  unpausable: 'scene `unpausable` → the kernel runs it on ticks Game `time_scale` freezes; everything else waits',
  clamp: 'scene `clamps` → the kernel clamps the field after the behavior writes it',
  floor: 'scene `clamps` (no max) → the kernel raises the field to the minimum after the behavior writes it',
  ceiling: 'scene `clamps` (no min) → the kernel lowers the field to the maximum after the behavior writes it',
  rate: 'scene `rates` → the kernel limits how far the field moved since this behavior last ran (amount × seconds)',
  cooldown: 'scene `cooldown` → the kernel ignores the trigger until it passes',
  delay: 'scene `delay` → the kernel ignores the trigger until the node has been out this long (stage start or spawn)',
  limit: 'scene `limit` → the kernel counts applied runs and switches the behavior off at the limit (a spawned copy starts fresh)',
  budget: 'scene `budget` → the kernel counts behavior-API calls per run; going over is a fault',
};
// Not a rule item, but enforced the same way: a trigger's `only if` condition
// (scene `trigger.where_expr`) is evaluated by the kernel before the behavior runs,
// and a condition that doesn't evaluate switches the behavior off at load (`bad-rule`).

function limits(b: Behavior): { cooldown: number; delay: number; limit: number | null; budget: number | null } {
  const nums = (type: string, key: string) => b.rules.filter((r) => r.type === type).map((r) => Number(r.params[key])).filter((n) => Number.isFinite(n) && n >= 0);
  const least = (xs: number[]) => (xs.length ? Math.min(...xs) : null);
  // Several of one limit: the strictest wins.
  return {
    cooldown: Math.max(0, ...nums('cooldown', 'seconds')),
    delay: Math.max(0, ...nums('delay', 'seconds')),
    limit: least(nums('limit', 'times').filter((n) => n >= 1).map(Math.floor)),
    budget: least(nums('budget', 'ops')),
  };
}

// ── Blocks (ENGINE.md, "Blocks") ─────────────────────────────────────────────

export { BLOCK_CHARS };

const isBlock = (kind: string) => hasKind(kind) && isKindOf(kind, 'Block') && !getKind(kind).abstract;

type Get = (key: string, d: FieldValue) => FieldValue;
const classGet = (kind: string): Get => (key, d) => classDefault(kind, key) ?? d;

/** The block classes a tilemap's palette resolves to, plus any they turn into. */
function resolvePalette(map: Palette) {
  const chars = new Map<string, string>(Object.entries(map).filter(([c, k]) => c.length === 1 && c !== '.' && c !== ' ' && isBlock(k)));
  if (!chars.size) chars.set('#', 'Ground');
  const reserved = new Set<string>();
  /** A character no palette entry uses yet. */
  const freeChar = (): string | undefined => {
    const c = [...BLOCK_CHARS].find((x) => !chars.has(x) && !reserved.has(x));
    if (c) reserved.add(c);
    return c;
  };
  const charOf = (kind: string): string => {
    for (const [c, k] of chars) if (k === kind) return c;
    const c = freeChar() ?? '#';
    chars.set(c, kind);
    return c;
  };
  // `becomes` targets need a slot too (a treasure block turns into a spent one).
  for (const k of [...chars.values()]) {
    const b = String(classDefault(k, 'becomes') ?? '');
    if (isBlock(b)) charOf(b);
  }
  return { chars, charOf, freeChar };
}

/** One palette entry from a block's values (its class's, or a one-off cell's / placed block's own). */
function blockEntry(char: string, kind: string, charOf: (kind: string) => string, v: Get = classGet(kind)): Record<string, J> {
  const becomes = String(v('becomes', ''));
  return {
    char,
    name: kind,
    collision: v('collision', 'Solid'),
    friction: v('friction', 1),
    bounce: v('bounce', 0),
    damage: v('damage', 0),
    breakable: v('breakable', false),
    becomes: isBlock(becomes) ? charOf(becomes) : '',
    // Ground is terrain, drawn in the tilemap's style; so is a subclass that keeps Ground's
    // picture. One given a sprite of its own (a ? block made from Ground) draws that.
    sprite: isKindOf(kind, 'Ground') && getKind(kind).icon === getKind('Ground').icon ? '' : getKind(kind).icon,
    // A Lock Block: a held Key whose `opens` matches opens it.
    lock: String(v('lock', '')),
    // So behaviors can ask `b.is("Ground")` of a Ground subclass.
    classes: blockClasses(kind),
    // Fields added to the block's classes (below Block itself), for `ctx.block_at`.
    fields: Object.fromEntries(addedBlockFields(kind).map((f) => [f.key, v(f.key, f.default) as J])),
  };
}

/** A block class and its ancestors, up to and including Block. */
function blockClasses(kind: string): string[] {
  const chain = kindChain(kind).map((d) => d.kind);
  const i = chain.indexOf('Block');
  return i < 0 ? chain : chain.slice(0, i + 1);
}

/** Plain-valued fields declared below Block (by the developer, or by a block like Lock Block). */
export function addedBlockFields(kind: string) {
  const chain = kindChain(kind);
  const i = chain.findIndex((d) => d.kind === 'Block');
  return chain
    .slice(0, i < 0 ? chain.length : i)
    .flatMap((d) => d.fields)
    .filter((f) => ['float', 'int', 'uint', 'bool', 'text', 'enum'].includes(f.type));
}

/** Hidden entities for what blocks drop, and the kernel's `drops` list pointing at them. */
function dropsFor(mapId: string, cells: string[][], at: (c: string) => { kind: string; get: Get } | undefined, stage: Stage): { entities: Record<string, J>[]; drops: J[] } {
  const entities: Record<string, J>[] = [];
  const drops: J[] = [];
  cells.forEach((row, y) =>
    row.forEach((c, x) => {
      const block = at(c);
      if (!block) return;
      const item = String(block.get('drops', ''));
      if (!item || !hasKind(item) || getKind(item).abstract) return;
      const ids: string[] = [];
      for (let i = 0; i < Math.max(1, Number(block.get('drop_count', 1))); i++) {
        const id = `${mapId}:drop:${x},${y}:${i}`;
        const virtual: SceneNode = { id, kind: item, name: item, parent: null, children: [], values: { visible: false } };
        entities.push({ id, name: getKind(item).label, pool: true, chain: kindChain(item).map((d) => d.kind), parent: null, sprite: gameSprite(item), fields: fieldsOf(virtual, stage), behaviors: behaviorsOf(item), limits: limitsJson(item), animate: animateJson(item) });
        ids.push(id);
      }
      drops.push({ x, y, ids });
    }),
  );
  return { entities, drops };
}

/** A tilemap's `tiles` for the kernel. One-off cells get palette entries of their own. */
function tilesOf(n: SceneNode, stage: Stage, extra: Record<string, J>[]): Record<string, J> {
  const tileset = String(resolve(n, 'tileset', ''));
  const grid = String(resolve(n, 'cells', '')).split('\n').map((r) => [...r]);
  const { chars, charOf, freeChar } = resolvePalette((resolve(n, 'palette', { '#': 'Ground' }) as Palette) ?? {});
  const first = [...chars.values()][0];
  const kindOf = (c: string) => (c === '.' || c === ' ' ? undefined : (chars.get(c) ?? first));

  const own = new Map<string, { kind: string; get: Get }>();
  for (const [key, vals] of Object.entries((resolve(n, 'special', {}) as SpecialCells) ?? {})) {
    const [x, y] = key.split(',').map(Number);
    const kind = grid[y]?.[x] !== undefined ? kindOf(grid[y][x]) : undefined;
    if (!kind) continue;
    const get: Get = (k, d) => (k in vals ? vals[k] : (classDefault(kind, k) ?? d));
    const b = String(get('becomes', ''));
    if (isBlock(b)) charOf(b);
    const ch = freeChar();
    if (!ch) break;
    own.set(ch, { kind, get });
    grid[y][x] = ch;
  }

  const at = (c: string) => own.get(c) ?? (kindOf(c) ? { kind: kindOf(c)!, get: classGet(kindOf(c)!) } : undefined);
  const dropped = dropsFor(n.id, grid, at, stage);
  extra.push(...dropped.entities);
  const palette = [...[...own].map(([c, b]) => blockEntry(c, b.kind, charOf, b.get))];
  return {
    cells: grid.map((r) => r.join('')).join('\n'),
    layer: String(resolve(n, 'layer', 'Solid')),
    collides: resolve(n, 'collision', true) as boolean,
    style: TILESETS.find((t) => t.path === tileset || tileset.includes(t.style))?.style ?? 'meadow',
    // After the one-off entries: charOf may still add `becomes` targets while they're built.
    palette: [...[...chars].map(([c, k]) => blockEntry(c, k, charOf)), ...palette],
    drops: dropped.drops,
  };
}

/** Kernel-owned numbers a `Change` request may adjust (Game coins, a body's health, a weapon's ammo). */
function changeableOf(kind: string): string[] {
  const numeric = new Set(allFields(kind).filter((f) => ['float', 'int', 'uint'].includes(f.type)).map((f) => f.key));
  return [...new Set(kindChain(kind).flatMap((d) => d.kernelWrites ?? []))].filter((k) => numeric.has(k) && k !== 'time');
}

/** Every class some published behavior may wrap a node in (`wraps into …`). */
export function wrapTargets(project: Project): string[] {
  const out = new Set<string>();
  for (const list of Object.values(project.behaviors)) for (const b of list) if (!b.draft) for (const c of ruleList(b, 'wraps')) out.add(c);
  return [...out].filter((c) => hasKind(c) && !getKind(c).abstract);
}

/** State the kernel keeps live, which a wrap never resets (ENGINE.md, "Wrapping"). */
const LIVE = new Set(['position', 'velocity', 'visible']);

/**
 * The subclasses a node may wrap itself in (ENGINE.md, "Wrapping"): every class a
 * `wraps into` rule names that extends the node's class. Each carries what the
 * kernel swaps in: chain, sprite, behaviors, and the values the subclass sets or
 * adds (they win over the node's own while it's wrapped; live state is left alone).
 */
export function formsOf(project: Project, kind: string, stage: Stage, targets = wrapTargets(project)): J[] {
  const mineAll = targets.filter((c) => c !== kind && isKindOf(c, kind));
  if (!mineAll.length) return [];
  const base = new Set(allFields(kind).map((f) => f.key));
  const virtual = (k: string): SceneNode => ({ id: `form:${k}`, kind: k, name: k, parent: null, children: [], values: {} });
  const mine = fieldsOf(virtual(kind), stage);
  return mineAll.map((c) => {
      const live = new Set([...LIVE, ...kindChain(c).flatMap((d) => d.kernelWrites ?? [])]);
      const theirs = fieldsOf(virtual(c), stage);
      const fields = Object.fromEntries(Object.entries(theirs).filter(([k, v]) => !base.has(k) || (!live.has(k) && JSON.stringify(v) !== JSON.stringify(mine[k]))));
    return { class: c, chain: kindChain(c).map((d) => d.kind), sprite: gameSprite(c), fields, behaviors: behaviorsOf(c), changeable: changeableOf(c), limits: limitsJson(c), animate: animateJson(c) };
  });
}

/**
 * The stage as the kernel loads it. `live` replaces fields of global nodes for a
 * play session: the Game's run carried from the last stage, the Save file.
 * `wrapped` starts nodes in wraps carried from the stage before (innermost first).
 */
export function buildScene(project: Project, stage: Stage, live: Record<string, Record<string, J>> = {}, wrapped: Record<string, { class: string; left: number | null }[]> = {}): string {
  const targets = wrapTargets(project);
  const root = stage.nodes[stage.rootId];
  const bounds = resolve(root, 'bounds', { x: 120, y: 24 }) as Vec2;
  const keyboard = Object.values(project.globals).find((g) => g.kind === 'Keyboard');
  const bindings = (keyboard ? resolve(keyboard, 'bindings', {}) : classDefault('Keyboard', 'bindings')) as Bindings;

  const extra: Record<string, J>[] = [];
  const entities = Object.values(stage.nodes).map((n) => {
    const e: Record<string, J> = {
      id: n.id,
      name: n.parent === null ? stage.name : n.name,
      chain: kindChain(n.kind).map((d) => d.kind),
      parent: n.parent,
      sprite: gameSprite(n.kind),
      fields: fieldsOf(n, stage),
      behaviors: behaviorsOf(n.kind),
      limits: limitsJson(n.kind), animate: animateJson(n.kind),
    };
    const forms = targets.length ? formsOf(project, n.kind, stage, targets) : [];
    if (forms.length) e.forms = forms;
    if (wrapped[n.id]?.length) e.wrapped = wrapped[n.id];
    if (isKindOf(n.kind, 'Tilemap')) e.tiles = tilesOf(n, stage, extra);
    // Older projects: a block placed on its own is a one-cell tilemap at its (whole-tile) position.
    if (isBlock(n.kind)) {
      const p = resolve(n, 'position', { x: 0, y: 0 }) as Vec2;
      (e.fields as Record<string, J>).position = [Math.floor(p.x), Math.floor(p.y)];
      e.sprite = null;
      const chars = new Map([['A', n.kind]]);
      const charOf = (kind: string) => {
        for (const [c, k] of chars) if (k === kind) return c;
        const c = 'BCDEFGH'[chars.size - 1];
        chars.set(c, kind);
        return c;
      };
      const get: Get = (k, d) => resolve(n, k, d);
      const own = blockEntry('A', n.kind, charOf, get);
      const dropped = dropsFor(n.id, [['A']], (c) => (c === 'A' ? { kind: n.kind, get } : undefined), stage);
      extra.push(...dropped.entities);
      e.tiles = { cells: 'A', layer: 'Solid', collides: true, style: 'meadow', palette: [own, ...[...chars].slice(1).map(([c, k]) => blockEntry(c, k, charOf))], drops: dropped.drops };
    }
    return e;
  });
  entities.push(...extra);
  // Shoot weapons (a Bow) fire from a pool of hidden projectiles, `<weapon>:shot:<n>`:
  // the kernel never creates nodes mid-game.
  // Any class with a Shoot `attack` and a `projectile` (the kernel's weapon key fields, caps.rs), not just Weapons.
  for (const n of Object.values(stage.nodes)) {
    if (!allFields(n.kind).some((f) => f.key === 'projectile') || resolve(n, 'attack', '') !== 'Shoot') continue;
    const kind = String(resolve(n, 'projectile', ''));
    if (!kind || !hasKind(kind) || getKind(kind).abstract) continue;
    const ammo = Number(resolve(n, 'ammo', -1));
    for (let i = 0; i < (ammo >= 0 ? Math.min(ammo, 6) : 4); i++) {
      const id = `${n.id}:shot:${i}`;
      const virtual: SceneNode = { id, kind, name: kind, parent: null, children: [], values: { visible: false } };
      entities.push({ id, name: `${getKind(kind).label} ${i + 1}`, pool: true, chain: kindChain(kind).map((d) => d.kind), parent: null, sprite: gameSprite(kind), fields: fieldsOf(virtual, stage), behaviors: behaviorsOf(kind), limits: limitsJson(kind), animate: animateJson(kind) });
    }
  }
  // Behaviors that `spawns X up to N`: N sleeping X's per spawner, `<spawner>:spawn:<X>:<n>`.
  // The kernel wakes one for each `out.spawn` and puts it back on `out.despawn` (ENGINE.md, "Spawning").
  for (const n of Object.values(stage.nodes)) {
    const wanted = new Map<string, number>();
    // Its own behaviors, and those of every form it can wrap into (a FireHero's fireballs
    // must be there before the Hero becomes one: the kernel never creates entities).
    const kinds = [n.kind, ...targets.filter((c) => c !== n.kind && isKindOf(c, n.kind))];
    for (const k of kinds) for (const { behavior: b } of effectiveBehaviors(k)) for (const s of spawnList(b)) wanted.set(s.class, Math.max(wanted.get(s.class) ?? 0, s.max));
    for (const [kind, max] of wanted) {
      if (!hasKind(kind) || getKind(kind).abstract) continue;
      for (let i = 0; i < max; i++) {
        const id = `${n.id}:spawn:${kind}:${i}`;
        const virtual: SceneNode = { id, kind, name: kind, parent: null, children: [], values: { visible: false } };
        entities.push({ id, name: `${getKind(kind).label} ${i + 1}`, pool: true, spawner: n.id, chain: kindChain(kind).map((d) => d.kind), parent: null, sprite: gameSprite(kind), fields: fieldsOf(virtual, stage), behaviors: behaviorsOf(kind), limits: limitsJson(kind), animate: animateJson(kind) });
      }
    }
  }
  // Globals (Game, Save, any other) are entities too, so behaviors can read them and the
  // kernel can keep the run's score and lives. Nothing to draw or collide with. Keyboard
  // and Mouse are the input atoms: they reach the kernel as bindings and key states instead.
  for (const g of Object.values(project.globals)) {
    if (!hasKind(g.kind) || isKindOf(g.kind, 'Keyboard') || isKindOf(g.kind, 'Mouse')) continue;
    entities.push({ id: g.id, name: g.name, chain: kindChain(g.kind).map((d) => d.kind), parent: null, sprite: null, fields: { ...fieldsOf(g, stage), ...live[g.id] }, behaviors: behaviorsOf(g.kind), limits: limitsJson(g.kind), animate: animateJson(g.kind) });
  }

  // Kernel-owned numbers a `Change` request may adjust (Game coins, a body's health, a weapon's ammo).
  for (const e of entities) {
    const kind = (e.chain as string[])?.[0];
    if (!kind || !hasKind(kind)) continue;
    const owned = changeableOf(kind);
    if (owned.length) e.changeable = owned;
    // Pooled entities (block drops, shots, spawns) can wrap too: a dropped "mystery" item
    // can become one of its subclasses, like any placed node.
    if (e.pool && targets.length && !e.forms) {
      const forms = formsOf(project, kind, stage, targets);
      if (forms.length) e.forms = forms;
    }
  }

  return JSON.stringify({
    stage: {
      name: stage.name,
      gravity: resolve(root, 'gravity', 30),
      terminal_velocity: resolve(root, 'terminal_velocity', 20),
      bounds: [bounds.x, bounds.y],
      background: resolve(root, 'background', '#1d2a52'),
      scenery: {
        style: resolve(root, 'scenery', 'Auto'),
        parallax: resolve(root, 'scenery_parallax', 1),
        hidden: hiddenLayers(resolve(root, 'scenery_layers', '') as FieldValue),
      },
    },
    bindings,
    // Declared event data. The kernel refuses data an event doesn't declare (a fault).
    events: eventCatalog(project)
      .filter((e) => e.source === 'declared' && !e.draft)
      .map((e) => ({ name: e.name, data: e.data.map((d) => ({ key: d.key, type: d.type })) })),
    entities,
  });
}
