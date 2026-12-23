// Akimbo information model.
//
// CLASS vs INSTANCE
//   A class (NodeKindDef) is logic: the fields a node carries, their default
//   values, and the actions (with contracts) it runs. Classes inherit from one
//   another. Built-in classes ship with Akimbo; developers derive their own
//   (e.g. `Slime extends Enemy`) to set new defaults.
//   An instance (SceneNode) is a deployment of a class. It stores only the
//   values it overrides; everything else is read live from its class, so
//   editing a class updates every instance that hasn't overridden that field.
//
// SCOPE
//   'stage' classes are instanced inside a stage's scene tree.
//   'global' classes (Keyboard, Mouse) have exactly one instance per project,
//   outside every stage, readable by any action.
//
// BEHAVIORS (contracts.ts) belong to classes: every instance runs the same
// shipped code. Subclasses inherit behaviors and may override or disable them.
//
// Fields are one concept (CONTRACTS.md D6): a field some behavior `writes` is
// runtime state owned by that behavior; every other field is constant config.

import type { Behavior } from './contracts';
import type { ProjectArt } from './art';
import type { ProjectLimits } from './limits';
import type { ProjectAnimations } from './animations';

export type Vec2 = { x: number; y: number };
/** Named input → physical keys, e.g. { jump: ['Space', 'W'] }. */
export type Bindings = Record<string, string[]>;
/** A tilemap's block palette: cell character → Block class. */
export type Palette = Record<string, string>;
/** A tilemap's one-off cells: "x,y" (cell coordinates) → field values that differ from the block's class. */
export type SpecialCells = Record<string, Record<string, number | boolean | string>>;
export type FieldValue = number | boolean | string | Vec2 | Bindings | Palette | SpecialCells | string[] | number[];

export type FieldType =
  | 'float'
  | 'int'
  /** A whole number that can't go below 0. */
  | 'uint'
  | 'bool'
  | 'vec2'
  | 'color'
  | 'enum'
  | 'text'
  | 'asset'
  | 'nodeRef'
  | 'stageRef'
  | 'bindings'
  | 'tilegrid'
  | 'clip'
  /** The name of a class (or one deriving from `refKind`). */
  | 'classRef'
  /** A tilemap's block palette (`Palette`). */
  | 'palette'
  | 'specialCells'
  /** The Stage's backdrop: `Auto`, `Twilight`, `Cavern` or `None` (engine/scenery.ts). */
  | 'scenery'
  /** A list of texts (dialogue lines, item names). */
  | 'textList'
  /** A list of numbers (prices, waypoints' x). */
  | 'numberList'
  /** Backdrop layers switched off, comma-separated (`moon,stars`). */
  | 'sceneryLayers';

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  default: FieldValue;
  /** Sub-heading inside the class's inspector section. */
  group?: string;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  /** For 'enum'. */
  options?: string[];
  /** For 'asset'. */
  assetType?: 'image' | 'tileset' | 'audio';
  /** For 'nodeRef' and 'classRef': the class (or ancestor class) the reference must be. */
  refKind?: string;
  /** No action may claim this field (CONTRACTS.md D6). */
  const?: boolean;
  /** Shown in the inspector only while this holds; `get` reads the node's other fields. */
  showIf?: (get: (key: string) => FieldValue) => boolean;
  hint?: string;
}

/** The type of one piece of event data. */
export type DataType = 'number' | 'bool' | 'text' | 'vec2';

/** One piece of data an event carries (`Hit` carries `amount`, `height`, …). */
export interface EventDataDef {
  key: string;
  type: DataType;
  description?: string;
}

/** An event a class publishes for behaviors to trigger on, and the data it carries. */
export interface EventDef {
  name: string;
  description: string;
  data?: EventDataDef[];
  /** Still being written: not sent to the engine or agents until it's published. */
  draft?: boolean;
}

export type Category = 'core' | 'spatial' | 'visual' | 'effect' | 'body' | 'block' | 'logic' | 'possession' | 'system' | 'input';
export type Scope = 'stage' | 'global';

export type IconName =
  | 'stage'
  | 'node2d'
  | 'directory'
  | 'camera'
  | 'tilemap'
  | 'sprite'
  | 'body'
  | 'player'
  | 'enemy'
  | 'collectible'
  | 'goal'
  | 'area'
  | 'keyboard'
  | 'mouse'
  // Library classes
  | 'goblin'
  | 'skeleton'
  | 'bat'
  | 'ghost'
  | 'arrow'
  | 'hazard'
  | 'checkpoint'
  | 'spawner'
  | 'platform'
  | 'particles'
  | 'sound'
  | 'text'
  // Block tiles
  | 'tile_dirt'
  | 'block_ice'
  | 'block_spike'
  | 'block_treasure'
  | 'block_spent'
  | 'block_brick'
  | 'block_spring'
  | 'block_lock'
  | 'block_ledge'
  // Possessions
  | 'gem'
  | 'key'
  | 'potion'
  | 'chest'
  | 'gamepad'
  | 'save'
  | 'star'
  | 'sword'
  | 'bow';

export interface NodeKindDef {
  kind: string;
  label: string;
  category: Category;
  /** Pixel-art sprite (in the game and portraits). */
  icon: IconName;
  /** Vector icon for lists, when it differs from `icon` (e.g. every enemy reads as an enemy). */
  glyph?: string;
  /** Library pack it's filed under (library.ts). */
  pack?: string;
  /** Icon colour (CSS), for classes the developer styled; otherwise the category colour. */
  color?: string;
  /** Library classes registering this one brings along (besides its ancestors), e.g. Tilemap → Ground. */
  requires?: string[];
  /** In the library before the kernel draws or runs it. */
  preview?: boolean;
  /** Its icon is editor-only: in the game it draws nothing of its own (a zone, a text box), unless a subclass picks a sprite. */
  noArt?: boolean;
  extends?: string;
  /** Abstract classes can't be instanced, only extended. */
  abstract?: boolean;
  /** Defaults to 'stage'. */
  scope?: Scope;
  /** Ships with Akimbo (vs. defined by the developer). */
  builtin?: boolean;
  description: string;
  /** Fields the kernel itself writes each tick (e.g. a Body's position). */
  kernelWrites?: string[];
  fields: FieldDef[];
  /** Different defaults for fields inherited from a parent class (e.g. Enemy's `team`). */
  defaults?: Record<string, FieldValue>;
  /** Built-in behaviors this class ships with (seeded into the project). */
  behaviors: Behavior[];
  events?: EventDef[];
}

export interface SceneNode {
  id: string;
  kind: string;
  name: string;
  parent: string | null;
  children: string[];
  /** Only values this instance overrides; the rest come from its class. */
  values: Record<string, FieldValue>;
  /** How this instance looks in the editor's lists, over its class's look. */
  appearance?: Appearance;
}

/** Editor-only look: a vector icon (glyphs.tsx) and its colour. Never reaches the game. */
export interface Appearance {
  icon?: string;
  color?: string;
}

export interface Stage {
  id: string;
  name: string;
  rootId: string;
  nodes: Record<string, SceneNode>;
  /** Look of the stage's tab and root row. */
  appearance?: Appearance;
}

/** A change to an inherited event (`Project.eventEdits`). */
export interface EventEdit {
  description?: string;
  /** Extra data, after what the library declares. */
  data?: EventDataDef[];
}

/** A developer-defined class: a named subclass with its own fields, events and defaults. */
export interface UserClass {
  kind: string;
  extends: string;
  description: string;
  /** Fields this class adds on top of its parent's. */
  fields?: FieldDef[];
  /** Events this class declares (sent by its behaviors), with their data. */
  events?: EventDef[];
  /** Icon and colour in the editor; inherited from the parent class when unset. */
  appearance?: Appearance;
  /** Default sprite (pixel art) its instances draw; inherited from the parent class when unset. */
  sprite?: string;
}

export interface Project {
  name: string;
  /** Its file's name and Ship's handle for it (model/projectFiles.ts). Older projects: from the name. */
  id?: string;
  /** Save format version (store.ts `migrate`). */
  version?: number;
  /**
   * Library classes this project uses (library.ts). Only these, and the
   * developer's own classes, appear in the editor. Missing in older saves: then
   * every class Akimbo had before the library.
   */
  registered?: string[];
  /** Developer-defined classes. Built-ins live in the registry. */
  classes: UserClass[];
  /** Behaviors each class defines itself (built-ins are seeded here). */
  behaviors: Record<string, Behavior[]>;
  /** Inherited behavior names a class switches off, keyed by class. */
  disabledBehaviors: Record<string, string[]>;
  /**
   * Fields and events the developer added to built-in classes (Player, Enemy, …),
   * keyed by class. Their own classes keep theirs on the UserClass.
   */
  extensions?: Record<string, { fields?: FieldDef[]; events?: EventDef[] }>;
  /**
   * The developer's changes to events a library class declares (`PoweredUp`, `Collected`),
   * keyed by event name: a description of their own, and extra data. The data the library
   * declares stays as it is (the engine and library behaviors send it); extra data reads as
   * zero when a sender leaves it out, so the developer's own senders can fill it.
   */
  eventEdits?: Record<string, EventEdit>;
  /** Class-level default overrides, keyed by class then field. */
  classDefaults: Record<string, Record<string, FieldValue>>;
  /** One instance per global class. */
  globals: Record<string, SceneNode>;
  stages: Stage[];
  /** Sprite sheets drawn or imported in the Art Studio, by name (model/art.ts). */
  art?: ProjectArt;
  /** Field limits by class, then field: `{ Player: { health: { max: 'max_hp' } } }` (model/limits.ts). */
  limits?: ProjectLimits;
  /** Animation rules by class: which clip plays when (model/animations.ts). */
  animations?: ProjectAnimations;
}

export type Selection =
  | { type: 'instance'; id: string }
  | { type: 'global'; id: string }
  | { type: 'class'; kind: string }
  /** One painted cell of a tilemap (cell coordinates inside the map). */
  | { type: 'cell'; id: string; x: number; y: number };
