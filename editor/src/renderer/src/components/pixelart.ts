// Akimbo pixel art — fantasy medieval set.
//
// SPRITES: 16×16 full-color sprites. Each character is a palette key;
// '.' is transparent. 'k' is the shared outline color.
//   · node-kind sprites (stage, player, enemy, …) — referenced by kinds.ts icons
//   · tiles (tile_*) — picked by the kernel renderer per tileset style
//   · bestiary (goblin, skeleton, bat, ghost) — use as a Sprite `texture`
//   · armory (sword, dagger, axe, spear, mace, bow, arrow, staff, shield)
//   · treasure (heart, potion, mana, key, gem, chest) — pickups
//   · props (hazard, platform, checkpoint, torch, barrel, sign); `hazard` and
//     `platform` are what the library's Hazard and MovingPlatform draw in game
//   · frost tiles (tile_snow, tile_ice) for tileset style "frost"
// SPRITE_GROUPS lists the sheet by group for pickers; TILESETS the tile styles.
// GLYPHS: 8×8 one-color interface icons drawn in currentColor.
// '#' is solid, '+' is a 40% tint.

export interface Sprite {
  rows: string[];
  palette: Record<string, string>;
}

// ── Shared palette ───────────────────────────────────────────────────────────
// Pastel-leaning so the art sits on the editor's glass theme, but grounded in
// medieval materials: steel, gold, oak, leather, heraldic red and blue.

const K = '#1d1842'; // outline ink

const STEEL_HI = '#f4f6ff';
const STEEL = '#bcc4e0';
const STEEL_LO = '#7f88ab';
const GOLD = '#f6d36b';
const GOLD_LO = '#c4913c';
const OAK = '#c48d58';
const OAK_LO = '#8a5a34';
const LEATHER = '#9c6440';
const RED = '#e8667e';
const RED_LO = '#a83c5a';
const BLUE = '#86a4f2';
const SKIN = '#ffdcc0';
const BONE = '#f2ead6';
const BONE_LO = '#c4b898';
const GRASS = '#4fd66a';
const GRASS_HI = '#b6ff8a';
const GRASS_LO = '#23a05a';
const EARTH = '#c97f4c';
const EARTH_LO = '#9a5638';
const EARTH_DK = '#6e3a2c';
const STONE_CAP = '#dfe2ff';
const STONE_HI = '#aab3ff';
const STONE = '#7f86e2';
const STONE_LO = '#5a5cba';
const MORTAR = '#2a2058';
const FLOWER = '#ff6fae';
const BUTTERCUP = '#ffe14d';
const RUNE = '#6ef0ff';
const ARCANE = '#c9a6ff';
const ARCANE_LO = '#8a64e0';
const DUSK = '#8ea2ea';
const MOON = '#f9e6a8';
const OAK_HI = '#d9a066';
const GLASS = '#d6e0ff';
const MANA = '#6f9cff';
const MANA_LO = '#3f5fc8';
const GEM_LO = '#3fb4e0';
const FLAME = '#ff9a4a';
const FLAME_HI = '#ffd86b';
const FLAME_CORE = '#fff6d2';
const SPIRIT_LO = '#3f8fd8';
const SNOW = '#f4f8ff';
const SNOW_LO = '#c4d2f4';
const ICE = '#a9d8f6';
const ICE_LO = '#78a8e2';
const ICE_DK = '#4f6fc0';
const VENOM = '#a98ae6';
const VENOM_LO = '#6c4fb0';

// Rows shared by more than one sprite (palette swaps).
const SOIL = [
  'ddddddedddddddde',
  'edddddddddedddde',
  'dddddddddddddede',
  'eddddddddededdee',
  'ddeeddddddddddde',
  'ddedfdddddppddfe',
  'dddeddddddpfedee',
  'ddddddddddddddde',
  'ddddddddddddfdde',
  'ddpdddddddddcdde',
  'edfdddddddddddde',
  'ddddddddddddddde',
  'ddddeddddddeddee',
  'dddeddddddedddde',
  'dedfddddddddddde',
  'eeeeeeeeeeeeeeee',
];
const TURF = [
  '.l...g..l...g.l.',
  'glgpggglgygglgpg',
  'gggggggggggggggg',
  'ghggghgggghggghg',
  'hdhhdhhdhhhdhhdh',
  'dddddedddeddddde',
  'dddddfddddddddde',
  'ddddddddddddddde',
  'deddfddddddedede',
  'dddddfdeddcdedde',
  'ddddddddddfdddde',
  'deddeddeddddddee',
  'dddddddddddddede',
  'ddfdddddddddddde',
  'ddddddddddddddde',
  'eeeeeeeeeeeeeeee',
];
const FLASK = [
  '................',
  '.....kkkkkk.....',
  '.....kwwwwk.....',
  '.....kkkkkk.....',
  '......kggk......',
  '......kggk......',
  '....kkkggkkk....',
  '...kggggggggk...',
  '..kgcrrrrrrrgk..',
  '..kgcrrrrrrrrk..',
  '..krrrrrrrrrqk..',
  '..krrrrrrrrrqk..',
  '..krrrrrrrrqqk..',
  '...krrrrrrqqk...',
  '....kkkkkkkk....',
  '................',
];

/** A moving-platform slab, `w` px wide and 8 tall: capstone, brick, runes underneath. */
function slab(w: number): string[] {
  const row = (edge: string, fill: (x: number) => string) => edge + Array.from({ length: w - 2 }, (_, i) => fill(i + 1)).join('') + edge;
  return [
    'k'.repeat(w),
    row('k', () => 'u'),
    row('k', (x) => (x % 16 === 0 ? 'm' : x % 16 === 15 ? 't' : 's')),
    row('k', (x) => (x % 16 === 0 ? 'm' : x % 16 === 8 ? 'r' : x % 16 === 15 ? 't' : 's')),
    row('k', (x) => (x % 16 === 0 ? 'm' : 't')),
    'k'.repeat(w),
    row('.', (x) => (x % 8 === 4 ? 'r' : '.')),
    row('.', (x) => (x % 16 === 4 ? 'a' : '.')),
  ];
}

export const SPRITES = {
  // ── Node kinds ─────────────────────────────────────────────────────────────

  /** Stage: a keep on a hill under the moon. */
  stage: {
    palette: { k: K, s: DUSK, y: MOON, r: RED, t: STONE_HI, h: GRASS, b: GRASS_LO, g: EARTH, d: EARTH_LO },
    rows: [
      'kkkkkkkkkkkkkkkk',
      'ksssskrrsssssssk',
      'ksssskssssssyysk',
      'ksstststssssyysk',
      'ksstttttstststsk',
      'kssttkttsttkttsk',
      'ksstttttttttttsk',
      'ksstttttttttttsk',
      'kssttttkkkttttsk',
      'khhttttkkktttthk',
      'khhhhhhhdhhhhhhk',
      'khhbhhhhdhhhbhhk',
      'kgggggggdggggggk',
      'kgdggdggdggdggdk',
      'kddddddddddddddk',
      'kkkkkkkkkkkkkkkk',
    ],
  },
  /** Node2D: a cut amethyst rune-stone. */
  node2d: {
    palette: { k: K, a: ARCANE, c: '#ffffff', b: ARCANE_LO, g: GOLD },
    rows: [
      '................',
      '.......kk.......',
      '......kack......',
      '.....kaaaak.....',
      '....kaaaaaak....',
      '...kaaakkaaak...',
      '..kaaakggkaaak..',
      '.kaaakgbbgkabbk.',
      '.kaaakgbbgkabbk.',
      '..kaaakggkabbk..',
      '...kaaakkabbk...',
      '....kaaaabbk....',
      '.....kaabbk.....',
      '......kabk......',
      '.......kk.......',
      '................',
    ],
  },
  /** Camera: a brass spyglass. */
  camera: {
    palette: { k: K, g: GOLD, d: GOLD_LO, c: '#ffffff', w: LEATHER },
    rows: [
      '................',
      '................',
      '................',
      '................',
      '..........kkkkkk',
      '.....kkkkkkgcggk',
      '.kkkkwwwwwkgcggk',
      'kgggkwwwwwkggggk',
      'kdddkwwwwwkddddk',
      '.kkkkwwwwwkddddk',
      '.....kkkkkkddddk',
      '..........kkkkkk',
      '................',
      '................',
      '................',
      '................',
    ],
  },
  /** Tilemap: castle brickwork under turf. */
  tilemap: {
    palette: { k: K, h: GRASS, b: GRASS_LO, c: STONE_HI, s: STONE, v: STONE_LO },
    rows: [
      'kkkkkkkkkkkkkkkk',
      'khhhhhhhhhhhhhhk',
      'khbhhbhhhbhhbhhk',
      'kkkkkkkkkkkkkkkk',
      'kcssssvkcssssvkk',
      'ksssssvksssssvkk',
      'kvvvvvvkvvvvvvkk',
      'kkkkkkkkkkkkkkkk',
      'kssvkcssssvkcssk',
      'kssvksssssvksssk',
      'kvvvkvvvvvvkvvvk',
      'kkkkkkkkkkkkkkkk',
      'kcssssvkcssssvkk',
      'ksssssvksssssvkk',
      'kvvvvvvkvvvvvvkk',
      'kkkkkkkkkkkkkkkk',
    ],
  },
  /** Sprite: a gilded portrait frame. */
  sprite: {
    palette: { k: K, f: GOLD, b: GOLD_LO, s: '#f2ead6', h: RED, c: '#ffffff' },
    rows: [
      '................',
      '.kkkkkkkkkkkkkk.',
      '.kffffffffffffk.',
      '.kfkkkkkkkkkkfk.',
      '.kfksssssssskfk.',
      '.kfkshhshhsskfk.',
      '.kfkhchhhhhskfk.',
      '.kfkshhhhhsskfk.',
      '.kfksshhhssskfk.',
      '.kfkssshsssskfk.',
      '.kfksssssssskfk.',
      '.kfkkkkkkkkkkfk.',
      '.kbbbbbbbbbbbbk.',
      '.kkkkkkkkkkkkkk.',
      '................',
      '................',
    ],
  },
  /** Body: an oak crate. */
  body: {
    palette: { k: K, a: '#d9a066', b: OAK_LO, c: '#f2cf9a', d: OAK },
    rows: [
      '................',
      '.kkkkkkkkkkkkkk.',
      '.kccaaaaaaaaabk.',
      '.kakkkkkkkkkkbk.',
      '.kakddddddaakbk.',
      '.kakdddddaadkbk.',
      '.kakddddaaddkbk.',
      '.kakdddaadddkbk.',
      '.kakddaaddddkbk.',
      '.kakdaadddddkbk.',
      '.kakaaddddddkbk.',
      '.kakadddddddkbk.',
      '.kakkkkkkkkkkbk.',
      '.kbbbbbbbbbbbbk.',
      '.kkkkkkkkkkkkkk.',
      '................',
    ],
  },
  /** Player: a plumed knight in a blue tabard. */
  player: {
    palette: { k: K, r: RED, c: STEEL_HI, s: STEEL, t: STEEL_LO, f: SKIN, b: BLUE, g: GOLD, d: LEATHER },
    rows: [
      '......kkkk......',
      '.....krrrrk.....',
      '....kkkkkkkk....',
      '...kcsssssssk...',
      '...kssssssssk...',
      '...ksffffffsk...',
      '...ksfkffkfsk...',
      '...kssffffssk...',
      '....kkkkkkkk....',
      '..kkbbbbbbbbkk..',
      '.kskbbbgbbbbksk.',
      '.kkkbbgggbbbkkk.',
      '...kttttttttk...',
      '...ktttkktttk...',
      '...kddk..kddk...',
      '...kkkk..kkkk...',
    ],
  },
  /** Enemy: a dungeon slime. */
  enemy: {
    palette: { k: K, a: '#9fe08a', b: GRASS_LO, c: '#ffffff' },
    rows: [
      '................',
      '................',
      '................',
      '......kkkk......',
      '....kkaaaakk....',
      '...kaaaaaaaak...',
      '..kacaaaaaaaak..',
      '..kaccaaaaaaak..',
      '.kaaakaaaakaaak.',
      '.kaaakaaaakaaak.',
      '.kaaaaaaaaaaaak.',
      '.kaaaaakkaaaaak.',
      '.kbaaaaaaaaaabk.',
      '.kbbbbbbbbbbbbk.',
      '..kkkkkkkkkkkk..',
      '................',
    ],
  },
  /** Collectible: a gold crown-coin. */
  collectible: {
    palette: { k: K, y: GOLD, o: GOLD_LO, c: '#fff6d2' },
    rows: [
      '................',
      '................',
      '.....kkkkkk.....',
      '...kkyyyyyykk...',
      '..kycyyyyyyyok..',
      '.kycyyooooyyyok.',
      '.kyyyoyyyyoyyok.',
      '.kyyyoyyyyoyyok.',
      '.kyyyoyyyyoyyok.',
      '.kyyyyooooyyyok.',
      '..kyyyyyyyyyok..',
      '...kkooooookk...',
      '.....kkkkkk.....',
      '................',
      '................',
      '................',
    ],
  },
  /** Goal: a heraldic banner on an oak pole. */
  goal: {
    palette: { k: K, p: OAK, c: GOLD, a: RED, b: RED_LO, y: GOLD, g: STONE },
    rows: [
      '................',
      '...kkk..........',
      '...kck..........',
      '...kpkkkkkkkkk..',
      '...kpkaaaaaaaak.',
      '...kpkaaayaaak..',
      '...kpkaayyaak...',
      '...kpkaaayaaak..',
      '...kpkbbbbbbbbk.',
      '...kpkkkkkkkkk..',
      '...kpk..........',
      '...kpk..........',
      '...kpk..........',
      '..kgggk.........',
      '.kgggggk........',
      '.kkkkkkk........',
    ],
  },
  /** Area: a warded rune circle. */
  area: {
    palette: { k: K, a: ARCANE, f: 'rgba(201, 166, 255, 0.12)', c: '#ffffff' },
    rows: [
      '................',
      '.aaa..aaaa..aaa.',
      '.affffffffffffa.',
      '.afffffaafffffa.',
      '..fffffffffffff.',
      '..fffaffffafff..',
      '.afffffkkfffffa.',
      '.affaffkckfaffa.',
      '.affaffkkkfaffa.',
      '.afffffkkfffffa.',
      '..fffaffffafff..',
      '..ffffffffffff..',
      '.afffffaafffffa.',
      '.affffffffffffa.',
      '.aaa..aaaa..aaa.',
      '................',
    ],
  },
  /** Keyboard: oak keys on a parchment board. */
  keyboard: {
    palette: { k: K, p: BONE, a: OAK, b: BONE_LO },
    rows: [
      '................',
      '................',
      '................',
      'kkkkkkkkkkkkkkkk',
      'kppppppppppppppk',
      'kpapapapapapappk',
      'kpapapapapapappk',
      'kppppppppppppppk',
      'kppapapapapapapk',
      'kppapapapapapapk',
      'kppppppppppppppk',
      'kpaapaaaaaaapapk',
      'kbbbbbbbbbbbbbbk',
      'kkkkkkkkkkkkkkkk',
      '................',
      '................',
    ],
  },
  /** Mouse: parchment shell, gilded button. */
  mouse: {
    palette: { k: K, p: BONE, a: GOLD, b: BONE_LO, c: '#ffffff' },
    rows: [
      '................',
      '.......k........',
      '........k.......',
      '........k.......',
      '.....kkkkkk.....',
      '....kaakkppk....',
      '...kaaakkpppk...',
      '...kaaakkpppk...',
      '...kkkkkkkkkk...',
      '...kpppppppbk...',
      '...kcppppppbk...',
      '...kppppppbbk...',
      '....kppppbbk....',
      '.....kkkkkk.....',
      '................',
      '................',
    ],
  },

  // ── Tiles (16×16, seamless; chosen by the kernel per tileset style) ─────────

  /** Meadow surface: turf over earth. */
  tile_grass: {
    palette: { g: GRASS, l: GRASS_HI, h: GRASS_LO, d: EARTH, e: EARTH_LO, f: EARTH_DK, p: FLOWER, y: BUTTERCUP, c: RUNE },
    rows: TURF,
  },
  /** Meadow fill: packed earth with pebbles. */
  tile_dirt: {
    palette: { d: EARTH, e: EARTH_LO, f: EARTH_DK, p: '#b8b0d8', c: RUNE },
    rows: SOIL,
  },
  /** Castle surface: capstones with creeping moss over brick. */
  tile_stone_top: {
    palette: { w: STONE_CAP, u: STONE_HI, s: STONE, t: STONE_LO, m: MORTAR, g: GRASS, h: GRASS_LO, l: GRASS_HI, p: FLOWER },
    rows: [
      'lgglwwwwwglpglww',
      'ghgguuuuuuggghgu',
      'thghtttttttghttt',
      'mmhmmmmmmmmmhmmm',
      'uuhmuuuuuutmhuuu',
      'sstmussssstmlsss',
      'tttmtttttttmtttt',
      'mmmmmmmmmmmmmmmm',
      'uuuuuutmuuuuuutm',
      'ussssstmussssstm',
      'tttttttmtttttttm',
      'mmmmmmmmmmmmmmmm',
      'uutmuuuuuutmuuuu',
      'sstmussssstmusss',
      'tttmtttttttmtttt',
      'mmmmmmmmmmmmmmmm',
    ],
  },
  /** Castle fill: running-bond brick. */
  tile_stone: {
    palette: { u: STONE_HI, s: STONE, t: STONE_LO, m: MORTAR, v: '#4a4aa0' },
    rows: [
      'uuuuuutmuuuuuutm',
      'ussssstmusssvstm',
      'tttttttmtttttttm',
      'mmmmmmmmmmmmmmmm',
      'uutmuuuuuutmuuuu',
      'sstmusvssstmusss',
      'tttmtttttttmtttt',
      'mmmmmmmmmmmmmmmm',
      'uuuuuutmuuuuuutm',
      'usssvstmussssstm',
      'tttttttmtttttttm',
      'mmmmmmmmmmmmmmmm',
      'uutmuuuuuutmuuuu',
      'sstmussssstmusvs',
      'tttmtttttttmtttt',
      'mmmmmmmmmmmmmmmm',
    ],
  },

  // ── Blocks (the Block classes' tiles) ──
  block_ice: {
    palette: { w: '#f2fbff', i: '#bfe9ff', c: '#7cc8f2', d: '#4a8fd0' },
    rows: [
      'wwwwwwwwwwwwwwww',
      'wiiiiiiiiiiiwwic',
      'wiwwiiiiiiiiiiic',
      'wiwiiiiiiiiiiiic',
      'wiiiiiiiiiwiiiic',
      'wiiiiiiiiwiiiiic',
      'wiiiiiiiwiiiiiic',
      'wiiiiiiiiiiiiiic',
      'wiiiiiiiiiiiiiic',
      'wiiiwiiiiiiiiiic',
      'wiiwiiiiiiiiwiic',
      'wiwiiiiiiiiiwiic',
      'wiiiiiiiiiiiiiic',
      'wiiiiiiiiiiiiiic',
      'wccccccccccccccc',
      'dddddddddddddddd',
    ],
  },
  block_spike: {
    palette: { s: STEEL_HI, m: STEEL, l: STEEL_LO, k: K, b: STONE_LO, u: STONE, d: MORTAR },
    rows: [
      '................',
      '................',
      '...s.......s....',
      '...sl......sl...',
      '..sml.....sml...',
      '..smll....smll..',
      '.smmll...smmll..',
      '.smmlll..smmlll.',
      'smmmlll.smmmlll.',
      'smmmllllsmmmllll',
      'kkkkkkkkkkkkkkkk',
      'uuuuuuuuuuuuuuuu',
      'ubbbbbbdubbbbbbd',
      'ubbbbbbdubbbbbbd',
      'dddddddddddddddd',
      'kkkkkkkkkkkkkkkk',
    ],
  },
  block_treasure: {
    palette: { k: K, g: GOLD, l: GOLD_LO, w: '#fff6c8', r: RUNE, o: OAK_LO },
    rows: [
      'kkkkkkkkkkkkkkkk',
      'kwggggggggggggok',
      'kgwgggggggggglok',
      'kggggggrrgggggok',
      'kgggggrwwrggggok',
      'kggggrwwrrrgggok',
      'kgggrwwrrrrrggok',
      'kggggrrrrrrgggok',
      'kgggggrrrrggggok',
      'kggggggrrgggggok',
      'kgggggggggggggok',
      'kgwgggggggggglok',
      'kggggggggggggglk',
      'klllllllllllllok',
      'kooooooooooooook',
      'kkkkkkkkkkkkkkkk',
    ],
  },
  block_spent: {
    palette: { k: K, h: '#a8855e', b: '#8a6a4a', d: '#5e4532' },
    rows: [
      'kkkkkkkkkkkkkkkk',
      'khhhhhhhhhhhhhdk',
      'khdbbbbbbbbbbhdk',
      'khbbbbbbbbbbbbdk',
      'khbbbbbbbbbbbbdk',
      'khbbbbbbbbbbbbdk',
      'khbbbbbbbbbbbbdk',
      'khbbbbbbbbbbbbdk',
      'khbbbbbbbbbbbbdk',
      'khbbbbbbbbbbbbdk',
      'khbbbbbbbbbbbbdk',
      'khbbbbbbbbbbbbdk',
      'khdbbbbbbbbbbhdk',
      'khdddddddddddddk',
      'kddddddddddddddk',
      'kkkkkkkkkkkkkkkk',
    ],
  },
  block_brick: {
    palette: { h: '#f0907a', r: '#c8564e', d: '#8a3038', m: MORTAR },
    rows: [
      'hhhhhhhmhhhhhhhm',
      'hrrrrrdmhrrrrrdm',
      'hrrrrrdmhrrrrrdm',
      'dddddddmdddddddm',
      'mmmmmmmmmmmmmmmm',
      'hhhmhhhhhhhmhhhh',
      'rrdmhrrrrrdmhrrr',
      'rrdmhrrrrrdmhrrr',
      'dddmdddddddmdddd',
      'mmmmmmmmmmmmmmmm',
      'hhhhhhhmhhhhhhhm',
      'hrrrrrdmhrrrrrdm',
      'hrrrrrdmhrrrrrdm',
      'dddddddmdddddddm',
      'mmmmmmmmmmmmmmmm',
      'hhhmhhhhhhhmhhhh',
    ],
  },
  block_lock: {
    palette: { y: '#ffe08a', g: '#e6b23c', d: '#9a6a1c', k: '#2a1a10', r: '#b07a24' },
    rows: [
      'yyyyyyyyyyyyyyyd',
      'yggggggggggggggd',
      'ygrggggggggggrgd',
      'yggggggkkggggggd',
      'ygggggkkkkgggggd',
      'ygggggkkkkgggggd',
      'yggggggkkggggggd',
      'yggggggkkggggggd',
      'ygggggkkkkgggggd',
      'ygggggkkkkgggggd',
      'yggggggggggggggd',
      'yggggggggggggggd',
      'ygrggggggggggrgd',
      'yggggggggggggggd',
      'yggggggggggggggd',
      'dddddddddddddddd',
    ],
  },
  block_spring: {
    palette: { k: K, p: RED, q: RED_LO, s: STEEL_HI, m: STEEL, l: STEEL_LO, b: STONE_LO, u: STONE },
    rows: [
      '................',
      'kkkkkkkkkkkkkkkk',
      'kppppppppppppppk',
      'kqqqqqqqqqqqqqqk',
      'kkkkkkkkkkkkkkkk',
      '...smmmmmmmmml..',
      '....llllllllll..',
      '...smmmmmmmmml..',
      '....llllllllll..',
      '...smmmmmmmmml..',
      '....llllllllll..',
      '...smmmmmmmmml..',
      'kkkkkkkkkkkkkkkk',
      'kuuuuuuuuuuuuuuk',
      'kbbbbbbbbbbbbbbk',
      'kkkkkkkkkkkkkkkk',
    ],
  },
  block_ledge: {
    palette: { k: K, o: OAK, d: OAK_LO, l: LEATHER },
    rows: [
      'kkkkkkkkkkkkkkkk',
      'oooooooooooooooo',
      'oddoooooooddoooo',
      'dddddddddddddddd',
      'kkkkkkkkkkkkkkkk',
      '.kl..........lk.',
      '..kl........lk..',
      '...k........k...',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
    ],
  },

  // ── Bestiary (use as a Sprite `texture`; each has idle + walk clips) ───────

  /** Goblin: big ears, yellow eyes, rag tunic. */
  goblin: {
    palette: { k: K, g: '#a6d96e', h: '#6fa64e', y: '#ffe680', w: '#ffffff', l: LEATHER, d: OAK_LO },
    rows: [
      '................',
      '................',
      '....kkkkkkkk....',
      '.kk.kggggggk.kk.',
      '.kgkggggggggkgk.',
      '..kkggykggykkk..',
      '...kggggggggk...',
      '...kgggkwwkgk...',
      '....kkkkkkkk....',
      '..kgkllllllkgk..',
      '..khkllllllkhk..',
      '...kkllllllkk...',
      '....kddddddk....',
      '....khkkkkhk....',
      '....khk..khk....',
      '...kkkk..kkkk...',
    ],
  },
  /** Skeleton: bone soldier with ember eyes. */
  skeleton: {
    palette: { k: K, b: BONE, c: '#ffffff', d: BONE_LO, r: '#ff8a6b' },
    rows: [
      '................',
      '.....kkkkkk.....',
      '....kccbbbbk....',
      '...kcbbbbbbbk...',
      '...kbbbkkbkkk...',
      '...kbbbkrbkrk...',
      '...kbbbbbbbbk...',
      '....kbkbkbkbk...',
      '.....kkkkkkk....',
      '..kbkkbbbbkkbk..',
      '..kbkdkbbkdkbk..',
      '..kbkkbkkbkkbk..',
      '..kkk.kddk.kkk..',
      '.....kbkkbk.....',
      '.....kbkkbk.....',
      '....kkdkkdkk....',
    ],
  },
  /** Bat: cave bat, wings up (see clips for the downstroke). */
  bat: {
    palette: { k: K, p: '#a98ae6', q: '#6c4fb0', y: '#ffe680' },
    rows: [
      '................',
      '................',
      'k..............k',
      'kk....k..k....kk',
      'kpk..kqkkqk..kpk',
      'kppk.kqqqqk.kppk',
      'kpppkkqyyqkkpppk',
      '.kpppkqqqqkpppk.',
      '..kppkqqqqkppk..',
      '...kpkkqqkkpk...',
      '....k..kk..k....',
      '................',
      '................',
      '................',
      '................',
      '................',
    ],
  },
  /** Ghost: a drifting wraith. */
  ghost: {
    palette: { k: K, w: '#e6ecff', c: '#ffffff', d: '#aab6e6' },
    rows: [
      '................',
      '.....kkkkkk.....',
      '....kccwwwwk....',
      '...kcwwwwwwwk...',
      '...kwwwwwwwwk...',
      '...kwwwkwwkwk...',
      '...kwwwkwwkwk...',
      '...kwwwwwwwwk...',
      '...kwwwwwkkwk...',
      '..kwwwwwwwwwwk..',
      '.kwkwwwwwwwwkwk.',
      '..kwwwwwwwwwwk..',
      '..kdwwwwwwwwdk..',
      '..kddwwddwwddk..',
      '..kdk.kdk.kdkk..',
      '...k...k...k....',
    ],
  },

  // ── Armory (static; pointing up-right or upward) ───────────────────────────

  /** Longsword: steel blade, gold crossguard, leather grip. */
  sword: {
    palette: { k: K, c: STEEL_HI, s: STEEL, g: GOLD, d: LEATHER },
    rows: [
      '.............kkk',
      '............kcck',
      '...........kcsk.',
      '..........kcsk..',
      '.........kcsk...',
      '........kcsk....',
      '.......kcsk.....',
      '...kk.kcsk......',
      '...kgkcsk.......',
      '....kgggk.......',
      '....kdkgkk......',
      '...kdk.kgk......',
      '..kdk...kk......',
      '.kgk............',
      '.kk.............',
      '................',
    ],
  },
  /** Dagger: the longsword's short cousin. */
  dagger: {
    palette: { k: K, c: STEEL_HI, s: STEEL, g: GOLD_LO, d: OAK_LO },
    rows: [
      '................',
      '................',
      '................',
      '................',
      '.........kkk....',
      '........kcck....',
      '.......kcsk.....',
      '...kk.kcsk......',
      '...kgkcsk.......',
      '....kgggk.......',
      '....kdkgkk......',
      '...kdk.kgk......',
      '..kdk...kk......',
      '.kgk............',
      '.kk.............',
      '................',
    ],
  },
  /** Battle axe: double bit on an oak haft. */
  axe: {
    palette: { k: K, c: STEEL_HI, s: STEEL, w: OAK, d: LEATHER, g: GOLD },
    rows: [
      '......kkk.......',
      '...kkkkwkkkk....',
      '..kcsskwkssck...',
      '.kcssskwksssck..',
      '.kcssskwksssck..',
      '.kcssskwksssck..',
      '..kcsskwkssck...',
      '...kkkkwkkkk....',
      '......kwk.......',
      '......kwk.......',
      '......kdk.......',
      '......kdk.......',
      '......kwk.......',
      '......kwk.......',
      '......kgk.......',
      '......kkk.......',
    ],
  },
  /** Spear: leaf-blade head, gold collar. */
  spear: {
    palette: { k: K, c: STEEL_HI, s: STEEL, g: GOLD, w: OAK, d: OAK_LO },
    rows: [
      '.......kk.......',
      '......kcsk......',
      '......kcsk......',
      '.....kccssk.....',
      '.....kcsssk.....',
      '......kcsk......',
      '......kkkk......',
      '......kggk......',
      '......kwdk......',
      '......kwdk......',
      '......kwdk......',
      '......kwdk......',
      '......kwdk......',
      '......kwdk......',
      '......kggk......',
      '......kkkk......',
    ],
  },
  /** Mace: flanged iron head on an oak handle. */
  mace: {
    palette: { k: K, c: STEEL_HI, s: STEEL, t: STEEL_LO, g: GOLD, w: OAK },
    rows: [
      '................',
      '........k.......',
      '.......ksk......',
      '......kkkkk.....',
      '.....kccsssk....',
      '..kskcssssstksk.',
      '....ksssssttk...',
      '.....ksssttk....',
      '......kkkkk.....',
      '.......kgk......',
      '.......kwk......',
      '.......kwk......',
      '.......kwk......',
      '.......kwk......',
      '.......kgk......',
      '.......kkk......',
    ],
  },
  /** Longbow: recurved oak with a bone-white string. */
  bow: {
    palette: { k: K, w: OAK, d: LEATHER, c: BONE },
    rows: [
      '....kkk.........',
      '....ckwk........',
      '....c.kwk.......',
      '....c..kwk......',
      '....c...kwk.....',
      '....c...kwk.....',
      '....c....kwk....',
      '....c....kdk....',
      '....c....kdk....',
      '....c....kwk....',
      '....c...kwk.....',
      '....c...kwk.....',
      '....c..kwk......',
      '....c.kwk.......',
      '....ckwk........',
      '....kkk.........',
    ],
  },
  /** Arrow: red fletching, steel head (projectile). */
  arrow: {
    palette: { k: K, r: RED, w: OAK, c: STEEL_HI, s: STEEL },
    rows: [
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '.kk..........k..',
      '.krkkkkkkkkkksk.',
      'krrrwwwwwwwwwcsk',
      '.krkkkkkkkkkksk.',
      '.kk..........k..',
      '................',
      '................',
      '................',
      '................',
      '................',
    ],
  },
  /** Arcane staff: glowing orb in an oak claw. */
  staff: {
    palette: { k: K, c: '#ffffff', m: ARCANE, n: ARCANE_LO, w: OAK, d: OAK_LO },
    rows: [
      '......kkkk......',
      '.....kcmmmk.....',
      '....kcmmmmnk....',
      '....kmmmmmnk....',
      '.....kmmnnk.....',
      '....kwkkkkwk....',
      '.....kwwwwk.....',
      '......kwdk......',
      '......kwdk......',
      '......kwdk......',
      '......kwdk......',
      '......kwdk......',
      '......kwdk......',
      '......kwdk......',
      '......kwdk......',
      '......kkkk......',
    ],
  },
  /** Heater shield: steel rim, gold cross on red. */
  shield: {
    palette: { k: K, c: STEEL_HI, s: STEEL, r: RED, q: RED_LO, g: GOLD },
    rows: [
      '................',
      '..kkkkkkkkkkkk..',
      '..kcsssssssssk..',
      '..ksrrrggrrqsk..',
      '..ksrrrggrrqsk..',
      '..ksggggggggsk..',
      '..ksrrrggrrqsk..',
      '..ksrrrggrrqsk..',
      '..ksrrrggrrqsk..',
      '...ksrrggrqsk...',
      '...ksrrggrqsk...',
      '....ksrggqsk....',
      '.....ksggsk.....',
      '......kssk......',
      '.......kk.......',
      '................',
    ],
  },

  // ── Treasure (pickups; use as a Collectible's Sprite `texture`) ────────────

  /** Heart: a life restored. */
  heart: {
    palette: { k: K, r: RED, q: RED_LO, c: '#ffd0dc' },
    rows: [
      '................',
      '................',
      '................',
      '...kkk....kkk...',
      '..krrrk..krrrk..',
      '.krcrrrkkrrrrqk.',
      '.krccrrrrrrrrqk.',
      '.krcrrrrrrrrrqk.',
      '.krrrrrrrrrrrqk.',
      '..krrrrrrrrrqk..',
      '...krrrrrrrqk...',
      '....krrrrrqk....',
      '.....krrrqk.....',
      '......krqk......',
      '.......kk.......',
      '................',
    ],
  },
  /** Health potion: a corked flask of red tonic. */
  potion: {
    palette: { k: K, w: OAK, g: GLASS, c: '#ffffff', r: RED, q: RED_LO },
    rows: FLASK,
  },
  /** Mana potion: the same flask, arcane blue. */
  mana: {
    palette: { k: K, w: OAK, g: GLASS, c: '#ffffff', r: MANA, q: MANA_LO },
    rows: FLASK,
  },
  /** Key: a gold skeleton key. */
  key: {
    palette: { k: K, y: GOLD, o: GOLD_LO },
    rows: [
      '................',
      '................',
      '................',
      '................',
      '..kkkk..........',
      '.kyyyyk.........',
      'kyykkyykkkkkkkk.',
      'kyk..kyyyyyyyyyk',
      'kyykkyyoooooooyk',
      '.kooookkkkkyokyk',
      '..kkkk.....kkkkk',
      '................',
      '................',
      '................',
      '................',
      '................',
    ],
  },
  /** Gem: a cut rune-crystal. */
  gem: {
    palette: { k: K, c: '#ffffff', a: RUNE, b: GEM_LO },
    rows: [
      '................',
      '................',
      '....kkkkkkkk....',
      '...kccaacaabk...',
      '..kcaaacaaabbk..',
      '.kkkkkkkkkkkkkk.',
      '.kaaaaabbbbbbbk.',
      '..kcaaabbbbbbk..',
      '...kaaabbbbbk...',
      '....kcabbbbk....',
      '.....kabbbk.....',
      '......kabk......',
      '.......kk.......',
      '................',
      '................',
      '................',
    ],
  },
  /** Star: a power-up, gold with a bright facet. */
  star: {
    palette: { k: K, y: GOLD, o: GOLD_LO, c: '#fff6d2' },
    rows: [
      '................',
      '.......kk.......',
      '......kcyk......',
      '......kcyk......',
      '.....kccyyk.....',
      'kkkkkkcyyyokkkkk',
      'kcccccyyyyyyyook',
      '.kcyyykyykyyyok.',
      '..kyyykyykyyok..',
      '...kyyyyyyyok...',
      '...kyyyyyyyok...',
      '..kyyyyookyyok..',
      '..kyyookk.kyook.',
      '.kyook.....kook.',
      '.kkk........kkk.',
      '................',
    ],
  },
  /** Chest: oak with gold bands and a lock. */
  chest: {
    palette: { k: K, a: OAK_HI, w: OAK, d: OAK_LO, g: GOLD, y: GOLD, o: GOLD_LO },
    rows: [
      '................',
      '................',
      '................',
      '..kkkkkkkkkkkk..',
      '.kagaaaaaaaagak.',
      '.kwgwwwwwwwwgwk.',
      '.kkkkkkyykkkkkk.',
      '.kwgwwkyykwwgwk.',
      '.kwgwwkookwwgwk.',
      '.kwgwwwkkwwwgwk.',
      '.kwgwwwwwwwwgwk.',
      '.kwgwwwwwwwwgwk.',
      '.kdgddddddddgdk.',
      '.kdoddddddddodk.',
      '.kkkkkkkkkkkkkk.',
      '................',
    ],
  },

  // ── Props (scenery and the library's bodies: Hazard, MovingPlatform) ───────

  /** Hazard: a row of steel spikes on a stone footing. */
  hazard: {
    palette: { k: K, c: STEEL_HI, s: STEEL, t: STEEL_LO, b: STONE, u: STONE_HI },
    rows: [
      '................',
      '................',
      '................',
      '................',
      '................',
      '.kk..kk..kk..kk.',
      '.kck.kck.kck.kck',
      'kcskkcskkcskkcsk',
      'kcskkcskkcskkcsk',
      'kcstkcstkcstkcst',
      'kcstkcstkcstkcst',
      'kkkkkkkkkkkkkkkk',
      'kuuuuuuuuuuuuuuk',
      'kbbbbbbbbbbbbbbk',
      'kbbbbbbbbbbbbbbk',
      'kkkkkkkkkkkkkkkk',
    ],
  },
  /** Moving platform: a floating rune-slab, three tiles wide. */
  platform: {
    palette: { k: K, u: STONE_CAP, s: STONE_HI, t: STONE, m: STONE_LO, r: RUNE, a: ARCANE },
    rows: slab(48),
  },
  /** Checkpoint: a stone brazier holding a spirit flame. */
  checkpoint: {
    palette: { k: K, c: '#ffffff', b: RUNE, n: SPIRIT_LO, u: STONE_CAP, s: STONE_HI, v: STONE },
    rows: [
      '................',
      '.......kk.......',
      '......kcck......',
      '.....kbccbk.....',
      '....kbbccbbk....',
      '....kbnbbnbk....',
      '...kkknbbnkkk...',
      '..kuuuuuuuuuuk..',
      '..ksssssssssvk..',
      '...ksssssssvk...',
      '....kkkkkkkk....',
      '......ksvk......',
      '......ksvk......',
      '....kkksvkkk....',
      '....kuuuuuuk....',
      '....kkkkkkkk....',
    ],
  },
  /** Torch: a wall sconce with a live flame. */
  torch: {
    palette: { k: K, o: FLAME, y: FLAME_HI, c: FLAME_CORE, g: GOLD, w: OAK, d: OAK_LO, s: STEEL_LO },
    rows: [
      '................',
      '.......kk.......',
      '......kook......',
      '.....kooook.....',
      '.....koyyok.....',
      '.....kyccyk.....',
      '......kyyk......',
      '.....kkkkkk.....',
      '.....kggggk.....',
      '......kwwk......',
      '......kwdk......',
      '......kwdk......',
      '......kwdk......',
      '....kkkwdkkk....',
      '....kssssssk....',
      '....kkkkkkkk....',
    ],
  },
  /** Barrel: iron-hooped oak. */
  barrel: {
    palette: { k: K, a: OAK_HI, w: OAK, d: OAK_LO, t: STEEL_LO },
    rows: [
      '................',
      '................',
      '................',
      '....kkkkkkkk....',
      '...kaaaaaaaak...',
      '..kttttttttttk..',
      '..kwawwwwwwwdk..',
      '.kwawwwwwwwwwdk.',
      '.kwawwwwwwwwwdk.',
      '.kttttttttttttk.',
      '.kwawwwwwwwwwdk.',
      '.kwawwwwwwwwwdk.',
      '..kwawwwwwwwdk..',
      '..kttttttttttk..',
      '...kddddddddk...',
      '....kkkkkkkk....',
    ],
  },
  /** Signpost: an oak arrow pointing the way. */
  sign: {
    palette: { k: K, a: OAK_HI, w: OAK_LO, d: OAK, p: OAK },
    rows: [
      '................',
      '................',
      '.kkkkkkkkkkk....',
      '.kaaaaaaaaaak...',
      '.kawwkwwwkwaak..',
      '.kaaaaaaaaaaaak.',
      '.kdddddddddddk..',
      '.kkkkkkkkkkkk...',
      '......kpwk......',
      '......kpwk......',
      '......kpwk......',
      '......kpwk......',
      '......kpwk......',
      '......kpwk......',
      '.....kkpwkk.....',
      '.....kkkkkk.....',
    ],
  },

  // ── Bestiary, continued ────────────────────────────────────────────────────

  /** Mushroom: a walking toadstool. */
  mushroom: {
    palette: { k: K, r: RED, q: RED_LO, c: '#ffffff', b: BONE, d: BONE_LO },
    rows: [
      '................',
      '................',
      '.....kkkkkk.....',
      '...kkrrcrrrkk...',
      '..krccrrrrcrrk..',
      '.krrrrrrcrrrrqk.',
      '.krcrrrrrrrccqk.',
      '.kqqqqqqqqqqqqk.',
      '..kkkkkkkkkkkk..',
      '....kbbbbbbk....',
      '....kbkbbkbk....',
      '....kbbbbbbk....',
      '....kbbbbbdk....',
      '...kkdbbbbdkk...',
      '...kbbk..kbbk...',
      '...kkkk..kkkk...',
    ],
  },
  /** Spider: a cave spider with ember eyes. */
  spider: {
    palette: { k: K, p: VENOM, q: VENOM_LO, l: '#8f78d8', c: '#d8c8ff', y: '#ff8a6b' },
    rows: [
      '................',
      '................',
      '................',
      '................',
      '................',
      '......kkkk......',
      '.....kppppk.....',
      '....kpcpppqk....',
      '.lllkppppppklll.',
      'l...kkyppykk...l',
      'l.llkqqqqqqkll.l',
      'l.l..kkkkkk..l.l',
      'l.l..........l.l',
      '.l.l........l.l.',
      '.l.l........l.l.',
      '................',
    ],
  },

  // ── Frost tiles (tileset style "frost"; same shapes as the meadow) ─────────

  /** Frost surface: snowdrift over blue ice. */
  tile_snow: {
    palette: { g: SNOW, l: '#ffffff', h: SNOW_LO, d: ICE, e: ICE_LO, f: ICE_DK, p: '#ffffff', y: '#dff2ff', c: '#ffffff' },
    rows: TURF,
  },
  /** Frost fill: packed ice with frozen bubbles. */
  tile_ice: {
    palette: { d: ICE, e: ICE_LO, f: ICE_DK, p: '#e6f6ff', c: '#ffffff' },
    rows: SOIL,
  },
} satisfies Record<string, Sprite>;

/**
 * The sprite sheet in named groups, for pickers (a Sprite's texture, the
 * Library). Tiles are left out: the kernel picks them per tileset style.
 */
export const SPRITE_GROUPS: { id: string; label: string; names: SpriteId[] }[] = [
  { id: 'heroes', label: 'Heroes & kinds', names: ['player', 'enemy', 'collectible', 'goal', 'body', 'sprite', 'stage', 'tilemap', 'node2d', 'camera', 'area', 'keyboard', 'mouse'] },
  { id: 'bestiary', label: 'Bestiary', names: ['goblin', 'skeleton', 'bat', 'ghost', 'mushroom', 'spider'] },
  { id: 'treasure', label: 'Treasure', names: ['heart', 'potion', 'mana', 'key', 'gem', 'chest', 'star'] },
  { id: 'props', label: 'Props', names: ['hazard', 'platform', 'checkpoint', 'torch', 'barrel', 'sign'] },
  { id: 'armory', label: 'Armory', names: ['sword', 'dagger', 'axe', 'spear', 'mace', 'bow', 'arrow', 'staff', 'shield'] },
];

/** Tileset styles the kernel draws, with the sprites it picks for each. */
export const TILESETS: { style: string; label: string; path: string; top: SpriteId; fill: SpriteId }[] = [
  { style: 'meadow', label: 'Meadow', path: 'tiles/meadow.tset', top: 'tile_grass', fill: 'tile_dirt' },
  { style: 'cave', label: 'Castle', path: 'tiles/cave.tset', top: 'tile_stone_top', fill: 'tile_stone' },
  { style: 'frost', label: 'Frost', path: 'tiles/frost.tset', top: 'tile_snow', fill: 'tile_ice' },
];

export const GLYPHS = {
  brand: ['..##....', '.####...', '##..##..', '##..##..', '######..', '##..##..', '##..##..', '##..##..'],
  chevronRight: ['........', '...#....', '...##...', '...###..', '...##...', '...#....', '........', '........'],
  chevronDown: ['........', '........', '.#####..', '..###...', '...#....', '........', '........', '........'],
  plus: ['........', '...##...', '...##...', '.######.', '.######.', '...##...', '...##...', '........'],
  x: ['........', '.##..##.', '..####..', '...##...', '..####..', '.##..##.', '........', '........'],
  trash: ['..####..', '########', '........', '.######.', '.#.##.#.', '.#.##.#.', '.#.##.#.', '..####..'],
  search: ['.####...', '#....#..', '#....#..', '#....#..', '#....#..', '.####...', '.....##.', '......##'],
  eye: ['........', '..####..', '.#....#.', '#..##..#', '#..##..#', '.#....#.', '..####..', '........'],
  eyeOff: ['#.......', '.#####..', '.##...#.', '#..#...#', '#...#..#', '.#...##.', '..####..', '.......#'],
  play: ['..#.....', '..##....', '..###...', '..####..', '..####..', '..###...', '..##....', '..#.....'],
  pause: ['........', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '........'],
  step: ['........', '.#...##.', '.##..##.', '.###.##.', '.###.##.', '.##..##.', '.#...##.', '........'],
  stop: ['........', '.######.', '.######.', '.######.', '.######.', '.######.', '.######.', '........'],
  agent: ['....#...', '....#...', '.######.', '#......#', '#.#..#.#', '#......#', '#.####.#', '.######.'],
  ship: ['...#....', '...##...', '...###..', '...####.', '...#....', '########', '.######.', '..####..'],
  pointer: ['#.......', '##......', '#+#.....', '#++#....', '#+++#...', '#++###..', '##.#....', '...##...'],
  move: ['...##...', '..####..', '.#.##.#.', '########', '########', '.#.##.#.', '..####..', '...##...'],
  brush: ['......##', '.....###', '....###.', '...###..', '..###...', '.+##....', '++#.....', '++......'],
  hand: ['..#.#...', '.##.#.#.', '.##.###.', '.######.', '#######.', '.######.', '..#####.', '...###..'],
  grid: ['#######.', '#..#..#.', '#..#..#.', '#######.', '#..#..#.', '#..#..#.', '#######.', '........'],
  magnet: ['++...++.', '++...++.', '##...##.', '##...##.', '##...##.', '###.###.', '.#####..', '..###...'],
  fit: ['###..###', '#......#', '#......#', '........', '........', '#......#', '#......#', '###..###'],
  lock: ['..####..', '.##..##.', '.#....#.', '########', '###..###', '###..###', '########', '........'],
  kernel: ['..#.#...', '.#####..', '##+++##.', '.#+++#..', '##+++##.', '.#####..', '..#.#...', '........'],
  spark: ['....##..', '...##...', '..##....', '.#####..', '...##...', '..##....', '.##.....', '#.......'],
  revert: ['..#.....', '.##.....', '######..', '.##...#.', '..#...#.', '......#.', '..####..', '........'],
  rule: ['.######.', '#++++++#', '#++++++#', '#++++++#', '.#++++#.', '.#++++#.', '..#++#..', '...##...'],
  check: ['........', '......##', '.....##.', '#...##..', '##.##...', '.###....', '..#.....', '........'],
  goalTarget: ['..####..', '.#....#.', '#..##..#', '#.####.#', '#.####.#', '#..##..#', '.#....#.', '..####..'],
  image: ['########', '#......#', '#.#....#', '#....#.#', '#.#.####', '#.######', '########', '........'],
  audio: ['........', '....#...', '..#.#...', '..#.#.#.', '#.#.#.#.', '..#.#.#.', '..#.#...', '....#...'],
  link: ['........', '####....', '#..#....', '#..####.', '####..#.', '...#..#.', '...####.', '........'],
  branch: ['.#......', '.#...#..', '.#...#..', '.#..#...', '.###....', '.#......', '.#......', '........'],
  tree: ['###.....', '#.#.....', '###.....', '.#......', '.#.###..', '.###.#..', '...###..', '........'],
  classMark: ['...##...', '..#..#..', '.#....#.', '#......#', '#......#', '.#....#.', '..#..#..', '...##...'],
  instanceMark: ['...##...', '..####..', '.######.', '########', '########', '.######.', '..####..', '...##...'],
  globe: ['..####..', '.#.#..#.', '#..#...#', '########', '#..#...#', '#..#...#', '.#.#..#.', '..####..'],
  deploy: ['...##...', '...##...', '.######.', '..####..', '...##...', '........', '#......#', '########'],
} satisfies Record<string, string[]>;

export type SpriteId = keyof typeof SPRITES;
export type GlyphId = keyof typeof GLYPHS;


// ── Animations ───────────────────────────────────────────────────────────────
//
// A sheet's clips reuse its sprite's palette. Frames are 16×16 rows, derived
// from the base sprite with small pixel transforms so every frame stays on-model.
// Every creature sheet offers `idle` and `walk`, so swapping an Enemy's
// texture keeps its Animate behavior working.

export interface Clip {
  fps: number;
  loop: boolean;
  frames: string[][];
}

const EMPTY = '................';

/** Replace rows by index. */
function edit(rows: string[], changes: Record<number, string>): string[] {
  return rows.map((r, i) => changes[i] ?? r);
}

/** Move the whole image up (negative) or down (positive) by n rows. */
function shiftY(rows: string[], n: number): string[] {
  if (n === 0) return rows;
  if (n < 0) return [...rows.slice(-n), ...Array(-n).fill(EMPTY)];
  return [...Array(n).fill(EMPTY), ...rows.slice(0, rows.length - n)];
}

/** Squash: drop row `at` and pad the top, keeping the feet planted. */
function squash(rows: string[], at: number): string[] {
  return [EMPTY, ...rows.slice(0, at), ...rows.slice(at + 1)];
}

/** Stretch: duplicate row `at` and drop the top row. */
function stretch(rows: string[], at: number): string[] {
  return [...rows.slice(1, at + 1), rows[at], ...rows.slice(at + 1)];
}

/** Nearest-neighbour horizontal scale about the center (for spins). */
function scaleX(rows: string[], s: number): string[] {
  return rows.map((r) => {
    let out = '';
    for (let x = 0; x < 16; x++) {
      const src = Math.round(7.5 + (x - 7.5) / s);
      out += src >= 0 && src < 16 ? r[src] : '.';
    }
    return out;
  });
}

/** Ripple columns x0.. by a travelling wave (for flags), within rows y0..y1. */
function wave(rows: string[], x0: number, y0: number, y1: number, phase: number): string[] {
  const grid = rows.map((r) => r.split(''));
  const out = rows.map((r) => r.split(''));
  for (let x = x0; x < 16; x++) {
    const d = Math.round((Math.sin((x - x0) * 0.9 - phase) + 1) / 2);
    for (let y = y0; y <= y1; y++) out[y][x] = '.';
    for (let y = y0; y <= y1; y++) if (y + d <= y1 + 1) out[y + d][x] = grid[y][x];
  }
  return out.map((r) => r.join(''));
}

// knight
const P = SPRITES.player.rows;
const playerBlink = edit(P, { 6: '...ksffffffsk...' });
const playerStride = edit(P, { 13: '..ktttk..ktttk..', 14: '.kddk......kddk.', 15: '.kkkk......kkkk.' });
const playerPass = shiftY(P, -1);
const playerJump = edit(P, {
  8: '.kskkkkkkkkkksk.',
  9: '..kkbbbbbbbbkk..',
  10: '...kbbbgbbbbk...',
  11: '...kbbgggbbbk...',
  14: '....kdk..kdk....',
  15: '....kkk..kkk....',
});
const playerFall = edit(P, { 9: '.kskbbbbbbbbksk.', 10: '.kkkbbbgbbbbkkk.', 11: '...kbbgggbbbk...' });

// slime
const S = SPRITES.enemy.rows;
const slimeSquash = edit(squash(S, 5), { 14: '.kkkkkkkkkkkkkk.' });
const slimeStretch = stretch(S, 8);

// goblin
const GB = SPRITES.goblin.rows;
const goblinBlink = edit(GB, { 5: '..kkggkkggkkkk..' });
const goblinStride = edit(GB, { 13: '...khk....khk...', 14: '..khk......khk..', 15: '.kkkk......kkkk.' });
const goblinPass = shiftY(GB, -1);

// skeleton
const SK = SPRITES.skeleton.rows;
const skeletonChatter = edit(SK, { 7: '....kkbkbkbkk...', 5: '...kbbbkkbkkk...' });
const skeletonStride = edit(SK, { 13: '....kbk..kbk....', 14: '...kbk....kbk...', 15: '..kkdk....kdkk..' });
const skeletonPass = shiftY(SK, -1);

// bat
const BT = SPRITES.bat.rows;
const batDown = [
  EMPTY,
  EMPTY,
  EMPTY,
  '......k..k......',
  '.....kqkkqk.....',
  '.....kqqqqk.....',
  '..kkkkqyyqkkkk..',
  '.kpppkqqqqkpppk.',
  'kppppkqqqqkppppk',
  'kpppkkkqqkkkpppk',
  'kppk..k..k..kppk',
  'kpk..........kpk',
  'kk............kk',
  EMPTY,
  EMPTY,
  EMPTY,
];

// ghost
const GH = SPRITES.ghost.rows;
const ghostWisp = edit(GH, { 14: '..kkdk.kdk.kdk..', 15: '....k...k...k...' });

const C = SPRITES.collectible.rows;
const F = SPRITES.goal.rows;

// mushroom
const MU = SPRITES.mushroom.rows;
const mushroomBlink = edit(MU, { 10: '....kbbbbbbk....' });
const mushroomStride = edit(MU, { 13: '...kkdbbbbdkk...', 14: '..kbbk....kbbk..', 15: '..kkkk....kkkk..' });
const mushroomPass = edit(shiftY(MU, -1), { 15: '....kkkkkkkk....' });

// spider: legs scuttle in two sets
const SP = SPRITES.spider.rows;
const spiderStep = edit(SP, {
  8: '..llkppppppkll..',
  9: '.l..kkyppykk..l.',
  10: 'l.llkqqqqqqkll.l',
  11: 'l.l..kkkkkk..l.l',
  12: '.l.l........l.l.',
  13: 'l..l........l..l',
  14: 'l...l......l...l',
});
const spiderBlink = edit(SP, { 9: 'l...kkppppkk...l' });

// heart & gem
const HT = SPRITES.heart.rows;
const GM = SPRITES.gem.rows;
const gemGlint = edit(GM, { 3: '...kccaacccbk...', 6: '.kaaaaabbbcbbbk.', 7: '..kcaaabbcbbbk..' });

// flames
const TO = SPRITES.torch.rows;
const torchLick = edit(TO, { 1: '......kk........', 2: '.....kook.......', 3: '.....kooook.....', 4: '.....kyoyok.....' });
const torchLean = edit(TO, { 1: '........kk......', 2: '.......kook.....', 3: '.....kooook.....', 4: '.....koyoyk.....' });
const CP = SPRITES.checkpoint.rows;
const spiritRise = edit(CP, { 1: '......kk........', 2: '.....kcck.......', 3: '.....kbccbk.....', 5: '....kbbnbnbk....' });
const spiritSway = edit(CP, { 1: '........kk......', 2: '.......kcck.....', 3: '.....kbccbk.....', 5: '....kbnbnbbk....' });

export const ANIMATIONS = {
  player: {
    idle: { fps: 3, loop: true, frames: [P, P, P, P, P, P, playerBlink, P] },
    run: { fps: 7, loop: true, frames: [playerStride, playerPass, playerStride, playerPass] },
    jump: { fps: 1, loop: false, frames: [playerJump] },
    fall: { fps: 1, loop: false, frames: [playerFall] },
  },
  enemy: {
    idle: { fps: 2, loop: true, frames: [S, slimeSquash] },
    walk: { fps: 5, loop: true, frames: [slimeStretch, S, slimeSquash, S] },
  },
  goblin: {
    idle: { fps: 3, loop: true, frames: [GB, GB, GB, GB, goblinBlink, GB] },
    walk: { fps: 7, loop: true, frames: [goblinStride, goblinPass, goblinStride, goblinPass] },
  },
  skeleton: {
    idle: { fps: 3, loop: true, frames: [SK, SK, skeletonChatter, SK, skeletonChatter, SK] },
    walk: { fps: 6, loop: true, frames: [skeletonStride, skeletonPass, skeletonStride, skeletonPass] },
  },
  bat: {
    idle: { fps: 4, loop: true, frames: [BT, batDown] },
    walk: { fps: 8, loop: true, frames: [BT, batDown] },
  },
  ghost: {
    idle: { fps: 2, loop: true, frames: [GH, shiftY(ghostWisp, -1)] },
    walk: { fps: 4, loop: true, frames: [GH, shiftY(ghostWisp, -1)] },
  },
  collectible: {
    idle: { fps: 4, loop: true, frames: [C, scaleX(C, 0.7), scaleX(C, 0.3), scaleX(C, 0.7)] },
  },
  goal: {
    idle: { fps: 3.5, loop: true, frames: [0, 1, 2, 3].map((f) => wave(F, 6, 3, 9, f * 1.6)) },
  },
  mushroom: {
    idle: { fps: 3, loop: true, frames: [MU, MU, MU, mushroomBlink, MU, squash(MU, 9)] },
    walk: { fps: 6, loop: true, frames: [mushroomStride, mushroomPass, mushroomStride, mushroomPass] },
  },
  spider: {
    idle: { fps: 2, loop: true, frames: [SP, SP, spiderBlink, SP] },
    walk: { fps: 10, loop: true, frames: [SP, spiderStep] },
  },
  heart: {
    idle: { fps: 4, loop: true, frames: [HT, HT, shiftY(HT, -1), shiftY(HT, -1)] },
  },
  gem: {
    idle: { fps: 5, loop: true, frames: [GM, GM, GM, GM, GM, gemGlint] },
  },
  torch: {
    idle: { fps: 8, loop: true, frames: [TO, torchLick, TO, torchLean] },
  },
  checkpoint: {
    idle: { fps: 6, loop: true, frames: [CP, spiritRise, CP, spiritSway] },
  },
} satisfies Record<string, Record<string, Clip>>;

export type SheetId = keyof typeof ANIMATIONS;

/** Clip names available for a sprite sheet (empty for static sprites). */
export function clipNames(sheet: string): string[] {
  return Object.keys((ANIMATIONS as Record<string, Record<string, Clip>>)[sheet] ?? {});
}

export function clipOf(sheet: string, clip: string): Clip | undefined {
  return (ANIMATIONS as Record<string, Record<string, Clip>>)[sheet]?.[clip];
}
