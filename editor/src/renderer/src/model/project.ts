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
  b.add(player, 'Sprite', 'Sprite', {}); // no texture: draws the class sprite
  b.nodes[root].values.spawn = player;
  b.add(root, 'Camera', 'Camera', { follow: player, position: { x: 10, y: 17.5 } });
  b.add(root, 'Tilemap', 'Ground', { tileset: 'tiles/meadow.tset', cells: meadowGround() });
  b.add(root, 'Tilemap', 'Backdrop', { tileset: 'tiles/meadow.tset', cells: meadowBackdrop(), layer: 'Background', collision: false, z_index: -10 });

  const enemies = b.add(root, 'Directory', 'Enemies');
  const slime = b.add(enemies, 'Slime', 'Slime', { position: { x: 21, y: 20 } });
  b.add(slime, 'Sprite', 'Sprite', {});
  const slime2 = b.add(enemies, 'Slime', 'Slime Fast', { position: { x: 48, y: 18 }, speed: 4.5 });
  b.add(slime2, 'Sprite', 'Sprite', { tint: '#c9b8ff' });
  b.add(enemies, 'CinderSlime', 'Cinder Slime', { position: { x: 36, y: 20 } });
  b.add(enemies, 'RimeSlime', 'Rime Slime', { position: { x: 62, y: 20 } });
  b.add(root, 'DeathFx', 'Death Effects');

  const coins = b.add(root, 'Directory', 'Coins');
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
  b.add(player, 'Sprite', 'Sprite', {}); // no texture: draws the class sprite
  b.nodes[root].values.spawn = player;
  b.add(root, 'Camera', 'Camera', { follow: player, position: { x: 10, y: 6 } });
  b.add(root, 'Tilemap', 'Rock', { tileset: 'tiles/cave.tset', cells: cavernRock() });
  b.add(root, 'Slime', 'Cave Slime', { position: { x: 32, y: 21 } });
  b.add(root, 'BlightSlime', 'Blight Slime', { position: { x: 52, y: 21 } });
  b.add(root, 'SlimeRegent', 'Slime Regent', { position: { x: 74, y: 21 } });
  b.add(root, 'DeathFx', 'Death Effects');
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

/** `DeathFx`'s rule for one slime kind: when it dies, spawn that kind's effect where it fell. */
function deathRule(name: string, effect: string, intent: string, where: string) {
  return behavior(name, { kind: 'event', event: 'Died', where }, {
    intent,
    rules: [item('spawns', { classes: [effect], max: 4 })],
  });
}

export function sampleProject(): Project {
  const classes: UserClass[] = [
    { kind: 'Slime', extends: 'Enemy', description: 'A slow, bouncy enemy. Most stages use a few.' },
    { kind: 'Coin', extends: 'Collectible', description: 'The standard pickup, worth 1.' },
    { kind: 'CinderSlime', extends: 'Slime', sprite: 'cinder_slime', description: 'A molten slime crowned with flame. Dies in a lava eruption.' },
    { kind: 'RimeSlime', extends: 'Slime', sprite: 'rime_slime', description: 'A frozen slime. Shatters into a star of ice when it dies.' },
    { kind: 'BlightSlime', extends: 'Slime', sprite: 'blight_slime', description: 'A toxic slime. Pops like a bubble and leaves drifting spores.' },
    { kind: 'SlimeRegent', extends: 'Slime', sprite: 'slime_regent', description: 'The crowned ruler of the slimes. Goes out in a blast of gold and confetti.' },
    {
      kind: 'DeathBurst',
      extends: 'Node2D',
      description: 'A one-shot effect: plays its `death` clip where it appears, then goes away. Subclasses pick the art.',
      fields: [{ key: 'burst_time', label: 'Burst Time', type: 'float', default: 0.6, unit: 's', min: 0.1, max: 10, step: 0.05, hint: 'How long the clip plays before the effect goes away.', group: 'Burst' }],
    },
    { kind: 'SlimeDeath', extends: 'DeathBurst', sprite: 'slime_death', description: 'Green goo and candy-bright droplets.' },
    { kind: 'CinderDeath', extends: 'DeathBurst', sprite: 'cinder_death', description: 'A lava eruption with rising embers.' },
    { kind: 'RimeDeath', extends: 'DeathBurst', sprite: 'rime_death', description: 'A shattering star of ice.' },
    { kind: 'BlightDeath', extends: 'DeathBurst', sprite: 'blight_death', description: 'A popping bubble and drifting spores.' },
    { kind: 'RegentDeath', extends: 'DeathBurst', sprite: 'regent_death', description: 'A royal blast of gold and confetti.' },
    { kind: 'DeathFx', extends: 'Node2D', description: 'Listens for deaths and plays each slime kind\'s death effect where it fell. One per stage.' },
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
      DeathBurst: [
        behavior('Play', { kind: 'tick' }, {
          intent: 'Play the `death` clip. Once it has been playing for `burst_time` seconds (anim_time), go away.',
          rules: [item('writes', { fields: ['animation'] })],
          checks: [item('always', { expr: 'animation is "idle" or animation is in clips' })],
        }),
      ],
      DeathFx: [
        deathRule('Slime', 'SlimeDeath', 'A plain Slime died (not one of its elemental kinds): spawn a SlimeDeath where it fell, at the event\'s x and y.', '"Slime" is in event.source.classes and not ("CinderSlime" is in event.source.classes or "RimeSlime" is in event.source.classes or "BlightSlime" is in event.source.classes or "SlimeRegent" is in event.source.classes)'),
        deathRule('Cinder', 'CinderDeath', 'A CinderSlime died: spawn a CinderDeath where it fell, at the event\'s x and y.', '"CinderSlime" is in event.source.classes'),
        deathRule('Rime', 'RimeDeath', 'A RimeSlime died: spawn a RimeDeath where it fell, at the event\'s x and y.', '"RimeSlime" is in event.source.classes'),
        deathRule('Blight', 'BlightDeath', 'A BlightSlime died: spawn a BlightDeath where it fell, at the event\'s x and y.', '"BlightSlime" is in event.source.classes'),
        deathRule('Regent', 'RegentDeath', 'A SlimeRegent died: spawn a RegentDeath where it fell, at the event\'s x and y.', '"SlimeRegent" is in event.source.classes'),
      ],
    },
    disabledBehaviors: {},
    classDefaults: {
      Slime: { speed: 1.5, gravity_scale: 1.2, size: { x: 0.9, y: 0.7 } },
      SlimeRegent: { health: 3, size: { x: 1.3, y: 1 } },
      SlimeDeath: { burst_time: 0.5 },
      CinderDeath: { burst_time: 0.58 },
      RimeDeath: { burst_time: 0.6 },
      BlightDeath: { burst_time: 0.8 },
      RegentDeath: { burst_time: 0.65 },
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
