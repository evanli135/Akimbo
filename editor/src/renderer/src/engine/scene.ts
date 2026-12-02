// Project → resolved scene JSON for the kernel (format: ENGINE.md, "Scene JSON").
// Instances get their class defaults merged in; behaviors carry the parts of
// their contract the kernel enforces at runtime.

import { contractHash, ruleList, type Behavior, type ContractItem } from '../model/contracts';
import { eventCatalog } from '../model/events';
import { parseExpr, type Expr } from '../model/script/expr';
import { allFields, classDefault, effectiveBehaviors, getKind, hasKind, isKindOf, kindChain } from '../model/kinds';
import type { Bindings, FieldValue, Palette, Project, SceneNode, SpecialCells, Stage, Vec2 } from '../model/types';
import { BLOCK_CHARS } from '../model/terrain';
import { TILESETS } from '../components/pixelart';

type J = unknown;

function resolve(node: SceneNode, key: string, fallback: FieldValue): FieldValue {
  return node.values[key] ?? classDefault(node.kind, key) ?? fallback;
}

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

function behaviorsOf(kind: string): J[] {
  return effectiveBehaviors(kind).map(({ behavior: b, owner }) => ({
    key: `${owner}.${b.name}`,
    trigger: b.trigger.where?.trim() ? { ...b.trigger, where: b.trigger.where, where_expr: tree(b.trigger.where) ?? null } : b.trigger,
    reads: ruleList(b, 'reads'),
    writes: ruleList(b, 'writes'),
    emits: ruleList(b, 'emits'),
    clamps: b.rules
      .filter((r) => r.type === 'clamp')
      .map((r) => ({ field: String(r.params.field ?? ''), min: String(r.params.min ?? ''), max: String(r.params.max ?? ''), min_expr: tree(r.params.min) ?? null, max_expr: tree(r.params.max) ?? null })),
    ...limits(b),
    checks: checksOf(b.checks),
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
  clamp: 'scene `clamps` → the kernel clamps the field after the behavior writes it',
  cooldown: 'scene `cooldown` → the kernel skips the behavior until it passes',
  budget: 'scene `budget` → the kernel counts behavior-API calls per run; going over is a fault',
};
// Not a rule item, but enforced the same way: a trigger's `only if` condition
// (scene `trigger.where_expr`) is evaluated by the kernel before the behavior runs,
// and a condition that doesn't evaluate switches the behavior off at load (`bad-rule`).

function limits(b: Behavior): { cooldown: number; budget: number | null } {
  const nums = (type: string, key: string) => b.rules.filter((r) => r.type === type).map((r) => Number(r.params[key])).filter((n) => Number.isFinite(n) && n >= 0);
  const budgets = nums('budget', 'ops');
  // Several of one limit: the strictest wins.
  return { cooldown: Math.max(0, ...nums('cooldown', 'seconds')), budget: budgets.length ? Math.min(...budgets) : null };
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
    // Ground (and its subclasses) is terrain: drawn in the tilemap's style.
    sprite: isKindOf(kind, 'Ground') ? '' : getKind(kind).icon,
    // A Lock Block: a held Key whose `opens` matches opens it.
    lock: String(v('lock', '')),
  };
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
        entities.push({ id, name: getKind(item).label, chain: kindChain(item).map((d) => d.kind), parent: null, sprite: getKind(item).icon, fields: fieldsOf(virtual, stage), behaviors: behaviorsOf(item) });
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

/**
 * The stage as the kernel loads it. `live` replaces fields of global nodes for a
 * play session: the Game's run carried from the last stage, the Save file.
 */
export function buildScene(project: Project, stage: Stage, live: Record<string, Record<string, J>> = {}): string {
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
      sprite: getKind(n.kind).icon,
      fields: fieldsOf(n, stage),
      behaviors: behaviorsOf(n.kind),
    };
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
  for (const n of Object.values(stage.nodes)) {
    if (!isKindOf(n.kind, 'Weapon') || resolve(n, 'attack', 'Swing') !== 'Shoot') continue;
    const kind = String(resolve(n, 'projectile', ''));
    if (!kind || !hasKind(kind) || getKind(kind).abstract) continue;
    const ammo = Number(resolve(n, 'ammo', -1));
    for (let i = 0; i < (ammo >= 0 ? Math.min(ammo, 6) : 4); i++) {
      const id = `${n.id}:shot:${i}`;
      const virtual: SceneNode = { id, kind, name: kind, parent: null, children: [], values: { visible: false } };
      entities.push({ id, name: `${getKind(kind).label} ${i + 1}`, chain: kindChain(kind).map((d) => d.kind), parent: null, sprite: getKind(kind).icon, fields: fieldsOf(virtual, stage), behaviors: behaviorsOf(kind) });
    }
  }
  // Game-wide globals (SYSTEM: Game, Save) are entities too, so behaviors can read them
  // and the kernel can keep the run's score and lives. Nothing to draw or collide with.
  for (const g of Object.values(project.globals)) {
    if (!hasKind(g.kind) || !isKindOf(g.kind, 'System')) continue;
    entities.push({ id: g.id, name: g.name, chain: kindChain(g.kind).map((d) => d.kind), parent: null, sprite: null, fields: { ...fieldsOf(g, stage), ...live[g.id] }, behaviors: behaviorsOf(g.kind) });
  }

  return JSON.stringify({
    stage: {
      name: stage.name,
      gravity: resolve(root, 'gravity', 30),
      terminal_velocity: resolve(root, 'terminal_velocity', 20),
      bounds: [bounds.x, bounds.y],
      background: resolve(root, 'background', '#1d2a52'),
    },
    bindings,
    // Declared event data. The kernel refuses data an event doesn't declare (a fault).
    events: eventCatalog(project)
      .filter((e) => e.source === 'declared' && !e.draft)
      .map((e) => ({ name: e.name, data: e.data.map((d) => ({ key: d.key, type: d.type })) })),
    entities,
  });
}
