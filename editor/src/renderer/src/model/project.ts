import { LEGACY_REGISTERED } from './library';
import { behavior, item } from './contracts';
import { allKinds, scopeOf, seedBehaviors, syncProject } from './kinds';
import { cavernRock, meadowBackdrop, meadowGround } from './levels';
import type { FieldValue, Project, SceneNode, Stage, UserClass } from './types';

let counter = 0;
export function newId(): string {
  counter += 1;
  return `n${Date.now().toString(36)}${counter.toString(36)}`;
}

export function makeNode(kind: string, name: string, parent: string | null, values: Record<string, FieldValue> = {}): SceneNode {
  return { id: newId(), kind, name, parent, children: [], values };
}

// ── Builder for the sample project ───────────────────────────────────────────

class StageBuilder {
  nodes: Record<string, SceneNode> = {};
  rootId: string;

  constructor(rootValues: Record<string, FieldValue>) {
    const root = makeNode('Stage', 'Stage', null, rootValues);
    this.nodes[root.id] = root;
    this.rootId = root.id;
  }

  add(parentId: string, kind: string, name: string, values: Record<string, FieldValue> = {}): string {
    const node = makeNode(kind, name, parentId, values);
    this.nodes[node.id] = node;
    this.nodes[parentId].children.push(node.id);
    return node.id;
  }

  build(id: string, name: string): Stage {
    return { id, name, rootId: this.rootId, nodes: this.nodes };
  }
}

function meadow(): Stage {
  const b = new StageBuilder({ bounds: { x: 140, y: 24 }, background: '#1d2a52' });
  const root = b.rootId;
  const player = b.add(root, 'Player', 'Player', { position: { x: 3, y: 20 } });
  b.add(player, 'Sprite', 'Sprite', { texture: 'player' });
  b.nodes[root].values.spawn = player;
  b.add(root, 'Camera', 'Camera', { follow: player, position: { x: 10, y: 17.5 } });
  b.add(root, 'Tilemap', 'Ground', { tileset: 'tiles/meadow.tset', cells: meadowGround() });
  b.add(root, 'Tilemap', 'Backdrop', { tileset: 'tiles/meadow.tset', cells: meadowBackdrop(), layer: 'Background', collision: false, z_index: -10 });

  const enemies = b.add(root, 'Node2D', 'Enemies');
  const slime = b.add(enemies, 'Slime', 'Slime', { position: { x: 21, y: 20 } });
  b.add(slime, 'Sprite', 'Sprite', { texture: 'enemy' });
  const slime2 = b.add(enemies, 'Slime', 'Slime Fast', { position: { x: 48, y: 18 }, speed: 4.5 });
  b.add(slime2, 'Sprite', 'Sprite', { texture: 'enemy', tint: '#c9b8ff' });

  const coins = b.add(root, 'Node2D', 'Coins');
  [
    { x: 12.5, y: 15.5 },
    { x: 13.5, y: 15.5 },
    { x: 30.5, y: 12.5 },
    { x: 57, y: 10.5 },
    { x: 70.5, y: 8.5 },
  ].forEach((position, i) => b.add(coins, 'Coin', `Coin ${i + 1}`, { position }));

  b.add(root, 'Area', 'Secret Trigger', { position: { x: 70.5, y: 9 }, event: 'SecretFound' });
  b.add(root, 'Goal', 'Flag', { position: { x: 134, y: 20 }, next_stage: 'stage-caverns' });
  return b.build('stage-meadow', 'Meadow');
}

function caverns(): Stage {
  const b = new StageBuilder({ gravity: 26, bounds: { x: 90, y: 40 }, background: '#120f2b' });
  const root = b.rootId;
  const player = b.add(root, 'Player', 'Player', { position: { x: 3, y: 6 } });
  b.add(player, 'Sprite', 'Sprite', { texture: 'player' });
  b.nodes[root].values.spawn = player;
  b.add(root, 'Camera', 'Camera', { follow: player, position: { x: 10, y: 6 } });
  b.add(root, 'Tilemap', 'Rock', { tileset: 'tiles/cave.tset', cells: cavernRock() });
  b.add(root, 'Slime', 'Cave Slime', { position: { x: 32, y: 21 } });
  b.add(root, 'Goal', 'Exit', { position: { x: 86, y: 36 } });
  return b.build('stage-caverns', 'Caverns');
}

/** Create the single instance of every global class. */
export function makeGlobals(): Record<string, SceneNode> {
  const globals: Record<string, SceneNode> = {};
  for (const k of allKinds()) {
    if (k.abstract || scopeOf(k.kind) !== 'global') continue;
    const node = makeNode(k.kind, k.label, null);
    globals[node.id] = node;
  }
  return globals;
}

export function sampleProject(): Project {
  const classes: UserClass[] = [
    { kind: 'Slime', extends: 'Enemy', description: 'A slow, bouncy enemy. Most stages use a few.' },
    { kind: 'Coin', extends: 'Collectible', description: 'The standard pickup, worth 1.' },
  ];
  const project: Project = {
    name: 'Meadow Run',
    version: 3,
    registered: [...LEGACY_REGISTERED],
    classes,
    behaviors: {
      ...seedBehaviors(),
      // The sample's custom class adds its own behavior on top of Enemy's.
      Slime: [
        behavior('Hop', { kind: 'every', seconds: 2 }, {
          intent: 'Hop in place every couple of seconds while patrolling.',
          rules: [item('writes', { fields: ['velocity.y'] }), item('clamp', { field: 'velocity.y', min: '-10', max: '0' })],
          checks: [item('always', { expr: 'velocity.y is at least -10' })],
          goals: [item('airtime', { min: 0.3, max: 0.6, scenario: 'idle' })],
        }),
      ],
    },
    disabledBehaviors: {},
    classDefaults: {
      Slime: { speed: 1.5, gravity_scale: 1.2, size: { x: 0.9, y: 0.7 } },
      Coin: { radius: 0.35 },
    },
    globals: {},
    stages: [],
  };
  syncProject(project); // classes must exist before instancing them
  project.globals = makeGlobals();
  project.stages = [meadow(), caverns()];
  return project;
}
