// Akimbo pixel art, the extended library: more sprites in the same 16×16
// fantasy style as pixelart.ts, which merges these into SPRITES, ANIMATIONS
// and SPRITE_GROUPS. Nothing here is special to the engine: a class or a
// Sprite uses any of them by name, like the built-in sheets.
//
//   · player variants: the Fire, Hammer and Umbrella players and their shots
//     (from the Power Lab example), plus six palette-swapped player skins
//     that share the player's idle/run/jump/fall clips
//   · creatures, nature, furnishings, loot and food
//
// Keep frames 16 wide (8×8 shots excepted) and use only palette keys:
// test/art.test.ts checks every sheet.

const HERO_SPRITES = {
  /** Fire Player: the knight powered up by a Fire Flower. */
  fire_player: {
    palette: {'k': '#1d1842', 'r': '#ffb43b', 'c': '#ffffff', 's': '#e8e2d6', 't': '#c4321f', 'f': '#ffdcc0', 'b': '#f6f1e4', 'g': '#e8382a', 'd': '#9c6440'},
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
  /** Hammer Player: the knight powered up by a Hammer. */
  hammer_player: {
    palette: {'k': '#1d1842', 'r': '#f6f1e4', 'c': '#f4f6ff', 's': '#bcc4e0', 't': '#2f6b34', 'f': '#ffdcc0', 'b': '#3f9a46', 'g': '#e8eef5', 'd': '#9c6440'},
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
  /** Umbrella Player: the knight floating under an Umbrella. */
  umbrella_player: {
    palette: {'k': '#1d1842', 'r': '#ff6fa8', 'c': '#f4f6ff', 's': '#bcc4e0', 't': '#7f88ab', 'f': '#ffdcc0', 'b': '#86a4f2', 'g': '#f6d36b', 'd': '#9c6440', 'p': '#ff6fa8', 'w': '#fff1f6', 'h': '#8a5a33'},
    rows: [
    '......kkkk......',
    '...kkkppppkkk...',
    '..kppwwppwwppk..',
    '.kpwwppwwppwwpk.',
    '.kkpkkpkkpkkpkk.',
    '.............h..',
    '......kkkk...h..',
    '.....krrrrk..h..',
    '....kkkkkkkk.h..',
    '...kcssssssskh..',
    '...ksssssssskh..',
    '...ksffffffskh..',
    '...ksfkffkfskh..',
    '...kssffffsskh..',
    '....kkkkkkkk.h..',
    '..kkbbbbbbbbkk..',
    '.kskbbbgbbbbksk.',
    '.kkkbbgggbbbkkk.',
    '...kttttttttk...',
    '...ktttkktttk...',
    '...kddk..kddk...',
    '...kkkk..kkkk...',
    ],
  },
  /** Fireball: a Fire Player's shot (8×8, spins). */
  fireball: {
    palette: {'k': '#9a1f12', 'o': '#ff7a1a', 'y': '#ffd23f', 'w': '#ffffff'},
    rows: [
    '..kkkk..',
    '.kooook.',
    'kowyyook',
    'koyyyyok',
    'koyyyyok',
    'kooyyook',
    '.kooook.',
    '..kkkk..',
    ],
  },
  /** Thrown Hammer: a Hammer Player's arcing throw (8×8, spins). */
  thrown_hammer: {
    palette: {'k': '#1b1020', 's': '#9aa4b1', 'c': '#e8eef5', 'd': '#5b6472', 'w': '#b0723a', 'b': '#6b3b1f'},
    rows: [
    '............',
    '.kkkkkkkkkk.',
    '.kccssssssk.',
    '.ksssssssdk.',
    '.kddddddddk.',
    '.kkkkwwkkkk.',
    '....kwwk....',
    '....kwwk....',
    '....kbbk....',
    '....kbbk....',
    '....kkkk....',
    '............',
    ],
  },
};

const HERO_ANIMATIONS = {
  fire_player: {
    idle: { fps: 3, loop: true, frames: [
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksffffffsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
      ] },
    run: { fps: 7, loop: true, frames: [
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '..ktttk..ktttk..', '.kddk......kddk.', '.kkkk......kkkk.'],
        ['.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...', '................'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '..ktttk..ktttk..', '.kddk......kddk.', '.kkkk......kkkk.'],
        ['.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...', '................'],
      ] },
    jump: { fps: 1, loop: false, frames: [
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '.kskkkkkkkkkksk.', '..kkbbbbbbbbkk..', '...kbbbgbbbbk...', '...kbbgggbbbk...', '...kttttttttk...', '...ktttkktttk...', '....kdk..kdk....', '....kkk..kkk....'],
      ] },
    fall: { fps: 1, loop: false, frames: [
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '.kskbbbbbbbbksk.', '.kkkbbbgbbbbkkk.', '...kbbgggbbbk...', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
      ] },
  },
  hammer_player: {
    idle: { fps: 3, loop: true, frames: [
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksffffffsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
      ] },
    run: { fps: 7, loop: true, frames: [
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '..ktttk..ktttk..', '.kddk......kddk.', '.kkkk......kkkk.'],
        ['.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...', '................'],
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '..ktttk..ktttk..', '.kddk......kddk.', '.kkkk......kkkk.'],
        ['.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...', '................'],
      ] },
    jump: { fps: 1, loop: false, frames: [
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '.kskkkkkkkkkksk.', '..kkbbbbbbbbkk..', '...kbbbgbbbbk...', '...kbbgggbbbk...', '...kttttttttk...', '...ktttkktttk...', '....kdk..kdk....', '....kkk..kkk....'],
      ] },
    fall: { fps: 1, loop: false, frames: [
        ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '.kskbbbbbbbbksk.', '.kkkbbbgbbbbkkk.', '...kbbgggbbbk...', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
      ] },
  },
  umbrella_player: {
    idle: { fps: 3, loop: true, frames: [
        ['......kkkk......', '...kkkppppkkk...', '..kppwwppwwppk..', '.kpwwppwwppwwpk.', '.kkpkkpkkpkkpkk.', '.............h..', '......kkkk...h..', '.....krrrrk..h..', '....kkkkkkkk.h..', '...kcssssssskh..', '...ksssssssskh..', '...ksffffffskh..', '...ksfkffkfskh..', '...kssffffsskh..', '....kkkkkkkk.h..', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '...kkkppppkkk...', '..kppwwppwwppk..', '.kpwwppwwppwwpk.', '.kkpkkpkkpkkpkk.', '.............h..', '......kkkk...h..', '.....krrrrk..h..', '....kkkkkkkk.h..', '...kcssssssskh..', '...ksssssssskh..', '...ksffffffskh..', '...ksfkffkfskh..', '...kssffffsskh..', '....kkkkkkkk.h..', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '...kkkppppkkk...', '..kppwwppwwppk..', '.kpwwppwwppwwpk.', '.kkpkkpkkpkkpkk.', '.............h..', '......kkkk...h..', '.....krrrrk..h..', '....kkkkkkkk.h..', '...kcssssssskh..', '...ksssssssskh..', '...ksffffffskh..', '...ksfkffkfskh..', '...kssffffsskh..', '....kkkkkkkk.h..', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '...kkkppppkkk...', '..kppwwppwwppk..', '.kpwwppwwppwwpk.', '.kkpkkpkkpkkpkk.', '.............h..', '......kkkk...h..', '.....krrrrk..h..', '....kkkkkkkk.h..', '...kcssssssskh..', '...ksssssssskh..', '...ksffffffskh..', '...ksfkffkfskh..', '...kssffffsskh..', '....kkkkkkkk.h..', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '...kkkppppkkk...', '..kppwwppwwppk..', '.kpwwppwwppwwpk.', '.kkpkkpkkpkkpkk.', '.............h..', '......kkkk...h..', '.....krrrrk..h..', '....kkkkkkkk.h..', '...kcssssssskh..', '...ksssssssskh..', '...ksffffffskh..', '...ksfkffkfskh..', '...kssffffsskh..', '....kkkkkkkk.h..', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '...kkkppppkkk...', '..kppwwppwwppk..', '.kpwwppwwppwwpk.', '.kkpkkpkkpkkpkk.', '.............h..', '......kkkk...h..', '.....krrrrk..h..', '....kkkkkkkk.h..', '...kcssssssskh..', '...ksssssssskh..', '...ksffffffskh..', '...ksfkffkfskh..', '...kssffffsskh..', '....kkkkkkkk.h..', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '...kkkppppkkk...', '..kppwwppwwppk..', '.kpwwppwwppwwpk.', '.kkpkkpkkpkkpkk.', '.............h..', '......kkkk...h..', '.....krrrrk..h..', '....kkkkkkkk.h..', '...kcssssssskh..', '...ksssssssskh..', '...ksffffffskh..', '...ksffffffskh..', '...kssffffsskh..', '....kkkkkkkk.h..', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
        ['......kkkk......', '...kkkppppkkk...', '..kppwwppwwppk..', '.kpwwppwwppwwpk.', '.kkpkkpkkpkkpkk.', '.............h..', '......kkkk...h..', '.....krrrrk..h..', '....kkkkkkkk.h..', '...kcssssssskh..', '...ksssssssskh..', '...ksffffffskh..', '...ksfkffkfskh..', '...kssffffsskh..', '....kkkkkkkk.h..', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
      ] },
    run: { fps: 7, loop: true, frames: [
        ['......kkkk......', '...kkkppppkkk...', '..kppwwppwwppk..', '.kpwwppwwppwwpk.', '.kkpkkpkkpkkpkk.', '.............h..', '......kkkk...h..', '.....krrrrk..h..', '....kkkkkkkk.h..', '...kcssssssskh..', '...ksssssssskh..', '...ksffffffskh..', '...ksfkffkfskh..', '...kssffffsskh..', '....kkkkkkkk.h..', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '..ktttk..ktttk..', '.kddk......kddk.', '.kkkk......kkkk.'],
        ['......kkkk......', '...kkkppppkkk...', '..kppwwppwwppk..', '.kpwwppwwppwwpk.', '.kkpkkpkkpkkpkk.', '.............h..', '.....krrrrk..h..', '....kkkkkkkk.h..', '...kcssssssskh..', '...ksssssssskh..', '...ksffffffskh..', '...ksfkffkfskh..', '...kssffffsskh..', '....kkkkkkkk.h..', '..kkbbbbbbbbkh..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...', '................'],
        ['......kkkk......', '...kkkppppkkk...', '..kppwwppwwppk..', '.kpwwppwwppwwpk.', '.kkpkkpkkpkkpkk.', '.............h..', '......kkkk...h..', '.....krrrrk..h..', '....kkkkkkkk.h..', '...kcssssssskh..', '...ksssssssskh..', '...ksffffffskh..', '...ksfkffkfskh..', '...kssffffsskh..', '....kkkkkkkk.h..', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '..ktttk..ktttk..', '.kddk......kddk.', '.kkkk......kkkk.'],
        ['......kkkk......', '...kkkppppkkk...', '..kppwwppwwppk..', '.kpwwppwwppwwpk.', '.kkpkkpkkpkkpkk.', '.............h..', '.....krrrrk..h..', '....kkkkkkkk.h..', '...kcssssssskh..', '...ksssssssskh..', '...ksffffffskh..', '...ksfkffkfskh..', '...kssffffsskh..', '....kkkkkkkk.h..', '..kkbbbbbbbbkh..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...', '................'],
      ] },
    jump: { fps: 1, loop: false, frames: [
        ['......kkkk......', '...kkkppppkkk...', '..kppwwppwwppk..', '.kpwwppwwppwwpk.', '.kkpkkpkkpkkpkk.', '.............h..', '......kkkk...h..', '.....krrrrk..h..', '....kkkkkkkk.h..', '...kcssssssskh..', '...ksssssssskh..', '...ksffffffskh..', '...ksfkffkfskh..', '...kssffffsskh..', '.kskkkkkkkkkkhk.', '..kkbbbbbbbbkk..', '...kbbbgbbbbk...', '...kbbgggbbbk...', '...kttttttttk...', '...ktttkktttk...', '....kdk..kdk....', '....kkk..kkk....'],
      ] },
    fall: { fps: 1, loop: false, frames: [
        ['......kkkk......', '...kkkppppkkk...', '..kppwwppwwppk..', '.kpwwppwwppwwpk.', '.kkpkkpkkpkkpkk.', '.............h..', '......kkkk...h..', '.....krrrrk..h..', '....kkkkkkkk.h..', '...kcssssssskh..', '...ksssssssskh..', '...ksffffffskh..', '...ksfkffkfskh..', '...kssffffsskh..', '....kkkkkkkk.h..', '.kskbbbbbbbbksk.', '.kkkbbbgbbbbkkk.', '...kbbgggbbbk...', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
      ] },
  },
  fireball: {
    idle: { fps: 12, loop: true, frames: [
        ['..kkkk..', '.kooook.', 'kowyyook', 'koyyyyok', 'koyyyyok', 'kooyyook', '.kooook.', '..kkkk..'],
        ['..kkkk..', '.kooook.', 'kooyywok', 'koyyyyok', 'koyyyyok', 'kooyyook', '.kooook.', '..kkkk..'],
        ['..kkkk..', '.kooook.', 'kooyyook', 'koyyyyok', 'koyyyyok', 'kooyywok', '.kooook.', '..kkkk..'],
        ['..kkkk..', '.kooook.', 'kooyyook', 'koyyyyok', 'koyyyyok', 'kowyyook', '.kooook.', '..kkkk..'],
      ] },
  },
  thrown_hammer: {
    idle: { fps: 12, loop: true, frames: [
        ['............', '.kkkkkkkkkk.', '.kccssssssk.', '.ksssssssdk.', '.kddddddddk.', '.kkkkwwkkkk.', '....kwwk....', '....kwwk....', '....kbbk....', '....kbbk....', '....kkkk....', '............'],
        ['............', '......kkkkk.', '......kdsck.', '......kdsck.', '.kkkkkkdssk.', '.kbbwwwdssk.', '.kbbwwwdssk.', '.kkkkkkdssk.', '......kdssk.', '......kddsk.', '......kkkkk.', '............'],
        ['............', '....kkkk....', '....kbbk....', '....kbbk....', '....kwwk....', '....kwwk....', '.kkkkwwkkkk.', '.kddddddddk.', '.kdsssssssk.', '.ksssssscck.', '.kkkkkkkkkk.', '............'],
        ['............', '.kkkkk......', '.ksddk......', '.kssdk......', '.kssdkkkkkk.', '.kssdwwwbbk.', '.kssdwwwbbk.', '.kssdkkkkkk.', '.kcsdk......', '.kcsdk......', '.kkkkk......', '............'],
      ] },
  },
};

/** The player's own frames (keys r c s t f b g d), shared by every palette-swapped skin. */
const PLAYER_FRAMES = {
  idle: { fps: 3, loop: true, frames: [
    ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
    ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
    ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
    ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
    ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
    ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
    ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksffffffsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
    ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
  ] },
  run: { fps: 7, loop: true, frames: [
    ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '..ktttk..ktttk..', '.kddk......kddk.', '.kkkk......kkkk.'],
    ['.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...', '................'],
    ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '..ktttk..ktttk..', '.kddk......kddk.', '.kkkk......kkkk.'],
    ['.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '..kkbbbbbbbbkk..', '.kskbbbgbbbbksk.', '.kkkbbgggbbbkkk.', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...', '................'],
  ] },
  jump: { fps: 1, loop: false, frames: [
    ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '.kskkkkkkkkkksk.', '..kkbbbbbbbbkk..', '...kbbbgbbbbk...', '...kbbgggbbbk...', '...kttttttttk...', '...ktttkktttk...', '....kdk..kdk....', '....kkk..kkk....'],
  ] },
  fall: { fps: 1, loop: false, frames: [
    ['......kkkk......', '.....krrrrk.....', '....kkkkkkkk....', '...kcsssssssk...', '...kssssssssk...', '...ksffffffsk...', '...ksfkffkfsk...', '...kssffffssk...', '....kkkkkkkk....', '.kskbbbbbbbbksk.', '.kkkbbbgbbbbkkk.', '...kbbgggbbbk...', '...kttttttttk...', '...ktttkktttk...', '...kddk..kddk...', '...kkkk..kkkk...'],
  ] },
};

// ── Helpers ──────────────────────────────────────────────────────────────────
// Rows of 8 characters are a left half, mirrored into 16; rows of 16 are used
// as they are. Every sprite is padded at the top to 16 rows, so it stands on
// its bottom row (the pivot is the feet).

const K = '#1d1842'; // outline ink, shared with pixelart.ts
const SKIN = '#ffdcc0';
const GOLD = '#f6d36b';
const GOLD_LO = '#c4913c';
const OAK_HI = '#d9a066';
const OAK = '#c48d58';
const OAK_LO = '#8a5a34';
const LEATHER = '#9c6440';
const RED = '#e8667e';
const RED_LO = '#a83c5a';
const BLUE = '#86a4f2';
const STEEL_HI = '#f4f6ff';
const STEEL = '#bcc4e0';
const STEEL_LO = '#7f88ab';
const STONE_HI = '#aab3ff';
const STONE = '#7f86e2';
const STONE_LO = '#5a5cba';
const LEAF = '#4fd66a';
const LEAF_HI = '#b6ff8a';
const LEAF_LO = '#23a05a';
const FLAME = '#ff9a4a';
const FLAME_HI = '#ffd86b';
const FLAME_CORE = '#fff6d2';
const PINK = '#ff6fae';
const BUTTER = '#ffe14d';

const BLANK = '................';

function art(...rows: string[]): string[] {
  const full = rows.map((r) => (r.length === 8 ? r + [...r].reverse().join('') : r));
  return [...Array(Math.max(0, 16 - full.length)).fill(BLANK), ...full];
}

/** Move the image up (negative) or down by n rows. */
function shiftY(rows: string[], n: number): string[] {
  if (n < 0) return [...rows.slice(-n), ...Array(-n).fill(BLANK)];
  return [...Array(n).fill(BLANK), ...rows.slice(0, rows.length - n)];
}

/** Swap two palette keys (a flicker, a blink). */
function swap(rows: string[], a: string, b: string): string[] {
  return rows.map((r) => [...r].map((c) => (c === a ? b : c === b ? a : c)).join(''));
}

/** Mirror left to right. */
function flipX(rows: string[]): string[] {
  return rows.map((r) => [...r].reverse().join(''));
}

/** Replace rows by index (counted from the top of the padded 16). */
function edit(rows: string[], changes: Record<number, string>): string[] {
  return rows.map((r, i) => changes[i] ?? r);
}

// ── Player skins: the player's own frames under a new palette ────────────────
// Keys: r crest, c helm shine, s helm, t greaves, f skin, b tunic, g belt gem, d boots.

const SKINS = {
  /** Frost Player: pale ice armor, a deep blue tunic. */
  frost_player: { k: K, r: '#dff2ff', c: '#ffffff', s: '#a9d8f6', t: '#78a8e2', f: SKIN, b: '#4f6fc0', g: '#ffffff', d: '#3a4a8a' },
  /** Shadow Player: violet night armor with a rose gem. */
  shadow_player: { k: K, r: '#c9a6ff', c: '#8a7ab8', s: '#4a3a78', t: '#2e2458', f: '#e8d0f0', b: '#6a3ab0', g: '#ff5a8a', d: '#241a40' },
  /** Gold Player: gilded from crest to boots (a star's power-up). */
  gold_player: { k: K, r: '#fff6d2', c: '#fffbe6', s: GOLD, t: GOLD_LO, f: SKIN, b: FLAME_HI, g: '#ffffff', d: OAK_LO },
  /** Ranger Player: a woodland scout in green. */
  ranger_player: { k: K, r: BUTTER, c: '#d9f0c0', s: '#6fa64e', t: '#4a7a3a', f: SKIN, b: LEAF_LO, g: GOLD, d: LEATHER },
  /** Storm Player: indigo armor that crackles cyan. */
  storm_player: { k: K, r: BUTTER, c: '#e8ecff', s: STONE, t: STONE_LO, f: SKIN, b: '#2a2058', g: '#6ef0ff', d: '#2a2058' },
  /** Royal Player: a crowned knight in rose and purple. */
  royal_player: { k: K, r: GOLD, c: '#ffffff', s: '#e58ad6', t: '#a8509e', f: SKIN, b: '#8a64e0', g: GOLD, d: '#5a3a8a' },
};

const skinSprites = Object.fromEntries(Object.entries(SKINS).map(([id, palette]) => [id, { palette, rows: PLAYER_FRAMES.idle.frames[0] }])) as unknown as Record<keyof typeof SKINS, { palette: Record<string, string>; rows: string[] }>;
const skinClips = Object.fromEntries(Object.keys(SKINS).map((id) => [id, PLAYER_FRAMES])) as unknown as Record<keyof typeof SKINS, typeof PLAYER_FRAMES>;

// ── Creatures ────────────────────────────────────────────────────────────────

const CRAB = art(
  '.kk.....',
  'krrk....',
  'krkrk...',
  '.krrk.kk',
  '..kk.kwk',
  '....kkrr',
  '...krrrr',
  '..krrrrr',
  '..krdrrr',
  '...kdddd',
  '..kk.k.k',
);
const crabStep = edit(CRAB, { 15: '.kk.k.k..k.k.kk.' });

const OWL = art(
  '..kk....',
  '..kbk.kk',
  '..kbbkbb',
  '.kbbbbbb',
  '.kbyyybb',
  '.kbykybb',
  '.kbyyybo',
  '.kblllll',
  '.kbldlll',
  '.kbllldl',
  '..kbllll',
  '...kbbbb',
  '....kook',
);
const owlBlink = edit(OWL, { 7: '.kbbbbbbbbbbbbk.', 8: '.kbkkkbbbbkkkbk.', 9: '.kbbbbboobbbbbk.' });

const WISP = art(
  '.......a',
  '......aa',
  '.....aba',
  '....abbb',
  '...abbcc',
  '...abccc',
  '...abckc',
  '...abccc',
  '....abcc',
  '.....abb',
  '......aa',
);

const IMP = art(
  '..kk....',
  '..khk...',
  '...khkkk',
  '...krrrr',
  '..krrrrr',
  '..krykrr',
  '..krrrrr',
  '..krrwkw',
  '...krrrr',
  '..kkdddd',
  '.krkdddd',
  '..k.kddd',
  '....kdkk',
  '....kkk.',
);
const impGrin = edit(IMP, { 9: '..krrwwwwwwwrrk.' });

const GOLEM = art(
  '....kkkk',
  '...kaaaa',
  '...karss',
  '...kssss',
  '.kkkkkkk',
  'kaakaaaa',
  'kaaksssr',
  'kssksssr',
  'kddkssss',
  'kkkkdddd',
  '...kddkk',
  '...kssk.',
  '..kkkkk.',
);
const golemGlow = swap(GOLEM, 'r', 'c');

const MIMIC = art(
  '.kkkkkkk',
  'kagaaaaa',
  'kwgwykww',
  'kkkkkkkk',
  'ktktktkt',
  'kwgwwwwk',
  'kwgwwwko',
  'kwgwwwwk',
  'kdgddddd',
  'kkkkkkkk',
);
const MIMIC_OPEN = art(
  '.kkkkkkk',
  'kagaaaaa',
  'kwgwykww',
  'kkkkkkkk',
  'ktmtmtmt',
  'kmmmmmmm',
  'kmmmrrrm',
  'kmmrrrrr',
  'ktmtmtmt',
  'kwgwwwwk',
  'kdgddddd',
  'kkkkkkkk',
);

const BEETLE = art(
  '...k....',
  '....k...',
  '.....kkk',
  '....kddd',
  '...kacaa',
  '..kacaak',
  '.kaaaaak',
  '.kaabaak',
  '.kabbbak',
  '.kabbbbk',
  '..kbbbbk',
  '.k.kkkkk',
  'k...k.k.',
);

const SNAIL = art(
  '.........kkkk...',
  '.k..k...kssssk..',
  'kbk.kbk.ksddssk.',
  '.kbkbk.ksdkkdsk.',
  '..kbbk.ksdksdsk.',
  '..kbbbkksddddsk.',
  '..kbbbbkkssssk..',
  '.kbbbbbbbkkkkbk.',
  'kbbbbbbbbbbbbbk.',
  'kllllllllllllk..',
  '.kkkkkkkkkkkk...',
);

const BEE = art(
  '...kk...',
  '..kwwk..',
  '..kwwwkk',
  '...kwwkk',
  '....kkyy',
  '...kyyyd',
  '..kyeyyd',
  '..kykyyd',
  '..kyyyyd',
  '...kyyyd',
  '....kkkk',
);
const beeFlap = edit(BEE, { 5: BLANK, 6: '...kk......kk...', 7: '..kwwk....kwwk..', 8: '..kwwwkkkkwwwk..' });

// ── Nature ───────────────────────────────────────────────────────────────────

const TREE = art(
  '.....kkk',
  '...kkhhg',
  '..khhggg',
  '.khggggg',
  '.kggggdg',
  'kggdgggg',
  'kgggggdg',
  'kdgggggg',
  '.kddgggd',
  '..kkdddd',
  '....kkkt',
  '......kt',
  '......kt',
  '.....kot',
  '....kkkk',
);

const PINE = art(
  '.......k',
  '......kh',
  '.....khg',
  '....kggg',
  '...kkggd',
  '....khgg',
  '...kgggg',
  '..kggggd',
  '.kkgggdd',
  '..khgggg',
  '.kgggggd',
  'kggggddd',
  'kkkkkkkt',
  '......kt',
  '......ko',
  '.....kkk',
);
const SNOWY_PINE = edit(PINE, { 3: '....kssssssk....', 6: '...kssggggssk...', 10: '.kssgggddgggssk.' });

const ROCK = art(
  '.....kkkkkk.....',
  '...kkaaaaaskk...',
  '..kaaaassssssk..',
  '.kaaammsssssdsk.',
  '.kaasmmmsssddsk.',
  'kaassssssssdddsk',
  'kassssssssddddsk',
  'ksssssssdddddddk',
  'kkkkkkkkkkkkkkkk',
);

const BUSH = art(
  '....kkkk',
  '..kkhhgg',
  '.khhgggg',
  'khgggfgg',
  'kgggfyfg',
  'kggggfgg',
  'kdgggggg',
  '.kddgggd',
  '..kkkkkk',
);

const CACTUS = art(
  '......kppk......',
  '.....kghgdk.....',
  '.....kghgdk.....',
  '.kk..kghgdk.....',
  'kgdk.kghgdk..kk.',
  'kgdk.kghgdk.kgdk',
  'kgdkkkghgdk.kgdk',
  '.kggggghgdkkkgdk',
  '..kkkkghgggggdk.',
  '.....kghgdkkkk..',
  '.....kghgdk.....',
  '.....kghgdk.....',
  '...kkkkkkkkkk...',
  '..ksssssssssssk.',
  '...kkkkkkkkkkk..',
);

const FLOWERS = art(
  '..f......b......',
  '.fyf....bwb..w..',
  '..f..y...b..wyw.',
  '..g.yfy..g...w..',
  '..g..y...g...g..',
  '.gg..g..gg..gg..',
  '..gg.gg.g..gg...',
  'gggggggggggggggg',
);
const flowersSway = edit(FLOWERS, { 8: '...f......b.....', 9: '..fyf....bwb..w.', 10: '...f.y....b.wyw.' });

const MUSHROOM_RING = art(
  '................',
  '..kkk......kkk..',
  '.krwrk....krwrk.',
  'krrrrrk..krrrrrk',
  'kkkkkkk..kkkkkkk',
  '..kwk......kwk..',
  '..kwk..kk..kwk..',
  '..kwk.krrk.kwk..',
  '.ggwgkkkkkgwgg..',
  'gggggg.kwk.ggggg',
  'gggggggkwkgggggg',
);

// ── Props ────────────────────────────────────────────────────────────────────

const CRATE = art(
  'kkkkkkkk',
  'kaaaaaaa',
  'kakkkkkk',
  'kakddwww',
  'kakwddww',
  'kakwwddw',
  'kakwwwdd',
  'kakwwwdd',
  'kakwwddw',
  'kakwddww',
  'kakddwww',
  'kakkkkkk',
  'kddddddd',
  'kkkkkkkk',
);

const DOOR = art(
  '....kkkk',
  '..kkssss',
  '.kssskkk',
  '.ksskaaa',
  'ksskawdw',
  'ksskawdw',
  'ksskawdw',
  'ksskawdwwdwgkssk',
  'ksskawdw',
  'ksskawdw',
  'ksskawdw',
  'ksskawdw',
  'ksskkkkk',
  'kmmmmmmm',
);

const LANTERN = art(
  '.......k',
  '......kh',
  '....kkkk',
  '...kmhhh',
  '....kggg',
  '....kgyo',
  '....kgoy',
  '....kgyy',
  '....kggg',
  '...kmhhh',
  '....kkkk',
);

const BANNER = art(
  '.kkkkkkkkkkkkkk.',
  'kppppppppppppppk',
  '.kkkkkkkkkkkkkk.',
  '..krrrrrrrrrrk..',
  '..krrrrggrrrrk..',
  '..krrrgyygrrrk..',
  '..krrrgyygrrrk..',
  '..krrrrggrrrrk..',
  '..krrrrrrrrrrk..',
  '..kdrrrrrrrrdk..',
  '...kdrrrrrrdk...',
  '....kdrrrrdk....',
  '.....kdrrdk.....',
  '......kddk......',
  '.......kk.......',
);

const FENCE = art(
  '.kk....kk....kk.',
  'kawk..kawk..kawk',
  'kawkkkkawkkkkawk',
  'kawaaaaawaaaaawk',
  'kawddddawddddawk',
  'kawkkkkawkkkkawk',
  'kawk..kawk..kawk',
  'kawkkkkawkkkkawk',
  'kawaaaaawaaaaawk',
  'kawddddawddddawk',
  'kawkkkkawkkkkawk',
  'kdwk..kdwk..kdwk',
  'kkkk..kkkk..kkkk',
);

const CAULDRON = art(
  '.....l....g.....',
  '...g.....l......',
  '.kkkkkkk',
  'kgglgggg',
  '.kmmmmmm',
  'kmhmmmmm',
  'kmhmmmmm',
  'kmmmmmmm',
  '.kmmmmmm',
  '..kkkkkk',
  '..k.oyoy',
  '.kk.oooo',
);
const cauldronBubble = edit(swap(CAULDRON, 'o', 'y'), { 4: '..g.....l...g...', 5: '.....g......l...' });

const BOMB = art(
  '..........y.o...',
  '.........oyo....',
  '.........f......',
  '........f.......',
  '.......khk......',
  '.....kkkkkk.....',
  '...kkddddddkk...',
  '..kdwwdddddddk..',
  '..kdwddddddddk..',
  '.kddddddddddddk.',
  '.kddddddddddddk.',
  '.kddddddddddhdk.',
  '..kddddddddhdk..',
  '..kddddddddddk..',
  '...kkddddddkk...',
  '.....kkkkkk.....',
);
const bombSpark = edit(BOMB, { 0: '.........o.y....', 1: '..........yoy...' });

const SPIKES = art(
  ...['..k..', '..k..', '.ksk.', '.ksk.', 'ksstk', 'ksstk'].map((r) => r.repeat(3) + '.'),
  'kddddddddddddddk',
  'kkkkkkkkkkkkkkkk',
);

const BOOKSHELF = art(
  'kkkkkkkkkkkkkkkk',
  'kwwwwwwwwwwwwwwk',
  'kwkkkkkkkkkkkkwk',
  'kwrbgkyvrkbgyvwk',
  'kwrbgkyvrkbgyvwk',
  'kwrbgyyvrbbgyvwk',
  'kwddddddddddddwk',
  'kwvrrbkgyrbkvrwk',
  'kwvrrbygyrbbvrwk',
  'kwvrrbygyrbbvrwk',
  'kwddddddddddddwk',
  'kwwwwwwwwwwwwwwk',
  'kkkkkkkkkkkkkkkk',
);

const LEVER_OFF = art(
  '.kkk............',
  'krrrk...........',
  'krrrk...........',
  '.kkhk...........',
  '....kh..........',
  '.....kh.........',
  '......kh........',
  '.......kk.......',
  '....kkkkkkkk....',
  '...kssssssssk...',
  '...kddddddddk...',
  '...kkkkkkkkkk...',
);
const LEVER_ON = flipX(LEVER_OFF);

const SIGNPOST = art(
  '.kkkkkkkkkkkkk..',
  'kaaaaaaaaaaaaaak',
  'kwiiwwiiiwiiwwak'.slice(0, 16),
  'kwwwwwwwwwwwwwak'.slice(0, 16),
  '.kdddddddddddkk.',
  '......kwk.......',
  '......kwk.......',
  '......kwk.......',
  '......kdk.......',
  '....kkkkkkk.....',
);

// ── Loot ─────────────────────────────────────────────────────────────────────

const CROWN = art(
  '.k....k.',
  'kgk..kgk',
  'kggkkggg',
  'kggrgggg',
  'kgggggbg',
  'kggggggg',
  'kooooooo',
  '.kkkkkkk',
);

const GEM_ROWS = art(
  '....kkkkkkkk....',
  '...kccaaaaaak...',
  '..kcaaaaaaabbk..',
  '.kaaaaaaaabbbbk.',
  '.kddddddddddddk.',
  '..kaaaaaabbbbk..',
  '...kaaaabbbbk...',
  '....kaabbbbk....',
  '.....kabbbk.....',
  '......kbbk......',
  '.......kk.......',
);
const gemGlint = edit(GEM_ROWS, { 6: '...kcwaaaaaak...', 7: '..kcwcaaaaabbk..' });

const COIN_STACK = art(
  '.....kkk',
  '....kyyc',
  '....kooo',
  '...kkkkk',
  '..kyyycc',
  '..kooooo',
  '..kkkkkk',
  '.kyyyccc',
  '.koooooo',
  '.kkkkkkk',
);

const SCROLL = art(
  '.kkkkkkk',
  'klplpppp',
  'kllkpiii',
  'kllkpppp',
  'kllkpiii',
  'kllkpppp',
  'kllkpiip',
  'kllkpppr',
  'klplpppp',
  '.kkkkkkk',
);

const RING = art(
  '......kk',
  '.....kac',
  '.....kaa',
  '....kkkk',
  '...kggkk',
  '..kgk...',
  '..kgk...',
  '..kok...',
  '...kok..',
  '....kkkk',
);

const AMULET = art(
  '.o......',
  '..o.....',
  '...o....',
  '....o...',
  '.....kkk',
  '....kggg',
  '...kgkaa',
  '...kgaab',
  '...kgabb',
  '....kgbb',
  '.....kgg',
  '......kk',
);

const GOBLET = art(
  '.kkkkkkk',
  '.krrrrrr',
  '.kgcgggg',
  '..kggggg',
  '..kgcggg',
  '...kgggg',
  '....kogg',
  '.....kko',
  '......ko',
  '......ko',
  '....kkgg',
  '...kgggg',
  '...kkkkk',
);

const MONEY_BAG = art(
  '......kk',
  '.....khl',
  '......ky',
  '.....kll',
  '...kkhll',
  '..khllll',
  '.khlllll',
  '.klllllyllllllk.',
  '.kllllyyylllllk.',
  '.klllllyllllllk.',
  '.kdlllllllllldk.',
  '..kddllllllddk..',
  '...kkkkkkkkkk...',
);

const KEY_RING = art(
  '....kkkk',
  '...kgggg',
  '..kgk..k',
  '..kgk...',
  '..kgk..k',
  '...kgggg',
  '....kkkk',
  '......kg',
  '......kg',
  '......kg',
  '......kgkk......',
  '......kgggk.....',
  '......kgkk......',
  '......kggk......',
  '.......kk.......',
);

// ── Food ─────────────────────────────────────────────────────────────────────

const APPLE = art(
  '..........kkk...',
  '.......kk.kggk..',
  '.......ksk.kk...',
  '........sk......',
  '...kkkk.',
  '..krrrrk',
  '.khrrrrr',
  '.khrrrrr',
  '.krrrrrr',
  '.krrrrrr',
  '.kdrrrrr',
  '..kdrrrr',
  '...kddrr',
  '....kkkk',
);

const CHEESE = art(
  '...........kk...',
  '........kkkhyk..',
  '.....kkkhhhyyyk.',
  '..kkkhhhyyyyyyk.',
  '.khhhyyyyyyyyyk.',
  '.kyyyyyoyyyyyyk.',
  '.kyoyyyyyyyoyyk.',
  '.kyyyyyyoyyyyyk.',
  '.kooooooooooook.',
  '.kkkkkkkkkkkkkk.',
);

const DRUMSTICK = art(
  '....kkkk........',
  '...khhmmk.......',
  '..khmmmmmk......',
  '..khmmmmmmk.....',
  '..kmmmmmmmk.....',
  '..kmmmmmmdk.....',
  '...kmmmmddk.....',
  '....kkmddk......',
  '......kkbk......',
  '.......kbbk.....',
  '........kbbkk...',
  '.......kbblbbk..',
  '........kblkbk..',
  '.........kk.kk..',
);

const BREAD = art(
  '....kkkk',
  '..kkahah',
  '.kaahaaa',
  'kaaaahaa',
  'kbaaaaha',
  'kbbaaaaa',
  'kdbbbbbb',
  '.kdddddd',
  '..kkkkkk',
);

const PIE = art(
  '.....kkk',
  '...kkcfc',
  '..kccfcf',
  '.kcfcfhf',
  'kccccccc',
  'kdcdcdcd',
  '.kdddddd',
  '..kkkkkk',
);

const FISH = art(
  '................',
  '.....kkkk.......',
  '...kkbbbbkk...kk',
  '..kbbbbbbbbk.kbk',
  '.kbwkbbbbbbbkbbk',
  '.kbkkbbbbbbbbbbk',
  'kbbbbbbbbbbbkbbk',
  '.kllbbbbbbbk.kbk',
  '..kkllllllk...kk',
  '....kkkkkk......',
);

const HAND_SPRITES = {
  // Creatures
  /** Crab: a red shore crab, claws up. */
  crab: { palette: { k: K, r: '#ff7a6b', d: '#c23a3a', w: '#ffffff' }, rows: CRAB },
  /** Owl: a wide-eyed night owl (blinks). */
  owl: { palette: { k: K, b: '#b07a4e', l: '#e8c79a', y: BUTTER, o: FLAME, d: '#7a4a2c' }, rows: OWL },
  /** Wisp: a floating spirit flame. */
  wisp: { palette: { k: K, a: '#8ff0ff', b: '#3fb4e0', c: '#ffffff' }, rows: WISP },
  /** Imp: a grinning little horned devil. */
  imp: { palette: { k: K, r: '#e8443a', d: '#9a1f2a', y: BUTTER, h: '#f2ead6', w: '#ffffff' }, rows: IMP },
  /** Golem: living stone with rune eyes (they glow). */
  golem: { palette: { k: K, a: STONE_HI, s: STONE, d: STONE_LO, r: '#6ef0ff', c: '#ffffff' }, rows: GOLEM },
  /** Mimic: a chest with teeth (chomps). */
  mimic: { palette: { k: K, a: OAK_HI, w: OAK, d: OAK_LO, g: GOLD, t: '#ffffff', r: RED, m: '#2a1030', y: BUTTER, o: GOLD_LO }, rows: MIMIC },
  /** Beetle: a jade shell beetle. */
  beetle: { palette: { k: K, a: '#6ee7b7', b: '#2fa58a', c: '#d4fff0', d: '#1e6b5c' }, rows: BEETLE },
  /** Snail: a slow pink-shelled snail. */
  snail: { palette: { k: K, s: '#ff9ad0', d: '#c2509e', b: '#f2e0a0', l: '#c4b06a' }, rows: SNAIL },
  /** Bee: a fuzzy bumblebee (flaps). */
  bee: { palette: { k: K, y: '#ffd23f', d: '#3a2a58', w: '#e8f4ff', e: '#ffffff' }, rows: BEE },
  /** Fish: a blue river fish. */
  fish: { palette: { k: K, b: '#7cc4ff', l: '#dff2ff', w: '#ffffff' }, rows: FISH },
  // Nature
  /** Tree: a round leafy oak. */
  tree: { palette: { k: K, g: LEAF, h: LEAF_HI, d: LEAF_LO, t: OAK, o: OAK_LO }, rows: TREE },
  /** Pine: a tall evergreen. */
  pine: { palette: { k: K, g: '#3fbf7a', d: '#1f7a5a', h: '#9af0b0', t: OAK, o: OAK_LO }, rows: PINE },
  /** Snowy Pine: an evergreen dusted with snow. */
  snowy_pine: { palette: { k: K, g: '#3fbf7a', d: '#1f7a5a', h: '#9af0b0', t: OAK, o: OAK_LO, s: '#f4f8ff' }, rows: SNOWY_PINE },
  /** Rock: a mossy boulder. */
  rock: { palette: { k: K, a: STONE_HI, s: STONE, d: STONE_LO, m: LEAF }, rows: ROCK },
  /** Bush: a flowering shrub. */
  bush: { palette: { k: K, g: LEAF, h: LEAF_HI, d: LEAF_LO, f: PINK, y: BUTTER }, rows: BUSH },
  /** Cactus: a desert cactus in bloom. */
  cactus: { palette: { k: K, g: '#6ad08a', d: '#3a9a5a', h: '#c8ffd8', p: PINK, s: GOLD }, rows: CACTUS },
  /** Flowers: a patch of wildflowers (sways). */
  flowers: { palette: { k: K, g: LEAF, f: PINK, y: BUTTER, b: BLUE, w: '#ffffff' }, rows: FLOWERS },
  /** Toadstools: a fairy ring of red caps. */
  toadstools: { palette: { k: K, r: '#ff4a5a', w: '#ffffff', g: LEAF }, rows: MUSHROOM_RING },
  // Props
  /** Crate: a braced wooden crate. */
  crate: { palette: { k: K, a: OAK_HI, w: OAK, d: OAK_LO }, rows: CRATE },
  /** Door: an oak door in a stone arch. */
  door: { palette: { k: K, w: OAK, d: OAK_LO, a: OAK_HI, s: STONE, g: GOLD, m: '#2a2058' }, rows: DOOR },
  /** Lantern: a hanging lantern (flickers). */
  lantern: { palette: { k: K, m: STEEL_LO, h: STEEL, g: FLAME_CORE, y: FLAME_HI, o: FLAME }, rows: LANTERN },
  /** Banner: a red heraldic banner with a gold sun. */
  banner: { palette: { k: K, r: RED, d: RED_LO, g: GOLD, y: FLAME_HI, p: OAK_LO }, rows: BANNER },
  /** Fence: a picket fence section. */
  fence: { palette: { k: K, w: OAK, a: OAK_HI, d: OAK_LO }, rows: FENCE },
  /** Cauldron: a bubbling witch's brew (bubbles). */
  cauldron: { palette: { k: K, m: '#3a3a5a', h: '#6a6a90', g: '#9fe08a', l: '#d8f070', o: FLAME, y: FLAME_HI }, rows: CAULDRON },
  /** Bomb: a round bomb with a lit fuse (sparks). */
  bomb: { palette: { k: K, d: '#3a3a5a', h: '#6a6a90', w: '#ffffff', f: OAK, y: FLAME_HI, o: FLAME }, rows: BOMB },
  /** Spikes: a row of steel floor spikes. */
  spikes: { palette: { k: K, s: STEEL_HI, t: STEEL, d: STEEL_LO }, rows: SPIKES },
  /** Bookshelf: a shelf of colorful tomes. */
  bookshelf: { palette: { k: K, w: OAK, d: OAK_LO, r: RED, b: BLUE, g: LEAF, y: GOLD, v: '#c9a6ff' }, rows: BOOKSHELF },
  /** Lever: a floor lever (`off` and `on` clips). */
  lever: { palette: { k: K, m: STEEL_LO, h: STEEL, s: STONE, d: STONE_LO, r: RED }, rows: LEVER_OFF },
  /** Signpost: a wooden direction sign. */
  signpost: { palette: { k: K, a: OAK_HI, w: OAK, d: OAK_LO, i: '#5a3a2c' }, rows: SIGNPOST },
  // Loot
  /** Crown: a jeweled gold crown. */
  crown: { palette: { k: K, g: GOLD, o: GOLD_LO, r: '#ff4a6a', b: '#6f9cff' }, rows: CROWN },
  /** Ruby: a cut red gem (glints). */
  ruby: { palette: { k: K, a: '#ff6b8a', b: '#c22a52', c: '#ffd0dc', d: '#8a1a3a', w: '#ffffff' }, rows: GEM_ROWS },
  /** Emerald: a cut green gem (glints). */
  emerald: { palette: { k: K, a: '#5fe08a', b: '#1f9a5a', c: '#d0ffe0', d: '#0f6a3a', w: '#ffffff' }, rows: GEM_ROWS },
  /** Sapphire: a cut blue gem (glints). */
  sapphire: { palette: { k: K, a: '#6f9cff', b: '#3f5fc8', c: '#d6e0ff', d: '#2a3a8a', w: '#ffffff' }, rows: GEM_ROWS },
  /** Amethyst: a cut violet gem (glints). */
  amethyst: { palette: { k: K, a: '#c9a6ff', b: '#8a64e0', c: '#f0e6ff', d: '#5a3aa8', w: '#ffffff' }, rows: GEM_ROWS },
  /** Topaz: a cut amber gem (glints). */
  topaz: { palette: { k: K, a: FLAME_HI, b: '#e0952a', c: '#fff6d2', d: '#a8601a', w: '#ffffff' }, rows: GEM_ROWS },
  /** Coin Stack: a pyramid of gold coins. */
  coin_stack: { palette: { k: K, y: GOLD, o: GOLD_LO, c: '#fff6d2' }, rows: COIN_STACK },
  /** Scroll: a sealed parchment scroll. */
  scroll: { palette: { k: K, p: '#f2ead6', l: '#c4b898', r: RED, i: STONE_LO }, rows: SCROLL },
  /** Ring: a gold ring with a cyan stone. */
  ring: { palette: { k: K, g: GOLD, o: GOLD_LO, a: '#6ef0ff', c: '#ffffff' }, rows: RING },
  /** Amulet: a violet pendant on a gold chain. */
  amulet: { palette: { k: K, g: GOLD, o: GOLD_LO, a: '#c9a6ff', b: '#8a64e0' }, rows: AMULET },
  /** Goblet: a gold goblet of wine. */
  goblet: { palette: { k: K, g: GOLD, o: GOLD_LO, c: '#fff6d2', r: RED_LO }, rows: GOBLET },
  /** Money Bag: a fat purse of gold. */
  money_bag: { palette: { k: K, l: LEATHER, d: '#6e3a2c', h: OAK, y: GOLD }, rows: MONEY_BAG },
  /** Key Ring: a big gold skeleton key. */
  key_ring: { palette: { k: K, g: GOLD }, rows: KEY_RING },
  // Food
  /** Apple: a shiny red apple. */
  apple: { palette: { k: K, r: '#ff4a5a', d: '#b8203a', h: '#ffb0b8', g: LEAF, s: OAK_LO }, rows: APPLE },
  /** Cheese: a wedge of holey cheese. */
  cheese: { palette: { k: K, y: FLAME_HI, o: '#e0a83a', h: '#fff2b0' }, rows: CHEESE },
  /** Drumstick: a roasted leg on the bone. */
  drumstick: { palette: { k: K, m: '#c97f4c', h: '#e8a878', d: '#9a5638', b: '#f2ead6', l: '#c4b898' }, rows: DRUMSTICK },
  /** Bread: a crusty loaf. */
  bread: { palette: { k: K, a: '#e8b070', b: '#c4884a', h: '#fff0c8', d: OAK_LO }, rows: BREAD },
  /** Pie: a berry pie with a lattice crust. */
  pie: { palette: { k: K, c: '#e8b070', d: '#c4884a', f: '#a8509e', h: '#d98ae0' }, rows: PIE },
};

const HAND_ANIMATIONS = {
  crab: { idle: { fps: 2, loop: true, frames: [CRAB, CRAB] }, walk: { fps: 8, loop: true, frames: [CRAB, crabStep] } },
  owl: { idle: { fps: 2, loop: true, frames: [OWL, OWL, OWL, owlBlink] } },
  wisp: { idle: { fps: 4, loop: true, frames: [WISP, shiftY(WISP, -1), shiftY(swap(WISP, 'a', 'b'), -2), shiftY(WISP, -1)] } },
  imp: { idle: { fps: 3, loop: true, frames: [IMP, shiftY(IMP, -1), IMP, impGrin] } },
  golem: { idle: { fps: 2, loop: true, frames: [GOLEM, GOLEM, golemGlow, GOLEM] } },
  mimic: { idle: { fps: 1, loop: true, frames: [MIMIC] }, chomp: { fps: 6, loop: true, frames: [MIMIC, MIMIC_OPEN] } },
  beetle: { idle: { fps: 3, loop: true, frames: [BEETLE, shiftY(BEETLE, -1)] } },
  snail: { idle: { fps: 1, loop: true, frames: [SNAIL] }, walk: { fps: 3, loop: true, frames: [SNAIL, shiftY(SNAIL, -1)] } },
  bee: { idle: { fps: 10, loop: true, frames: [BEE, beeFlap] } },
  fish: { idle: { fps: 3, loop: true, frames: [FISH, shiftY(FISH, -1)] } },
  flowers: { idle: { fps: 2, loop: true, frames: [FLOWERS, flowersSway] } },
  lantern: { idle: { fps: 6, loop: true, frames: [LANTERN, swap(LANTERN, 'y', 'o')] } },
  cauldron: { idle: { fps: 4, loop: true, frames: [CAULDRON, cauldronBubble] } },
  bomb: { idle: { fps: 10, loop: true, frames: [BOMB, bombSpark] } },
  lever: { off: { fps: 1, loop: false, frames: [LEVER_OFF] }, on: { fps: 1, loop: false, frames: [LEVER_ON] } },
  ruby: { idle: { fps: 4, loop: true, frames: [GEM_ROWS, GEM_ROWS, GEM_ROWS, gemGlint] } },
  emerald: { idle: { fps: 4, loop: true, frames: [GEM_ROWS, GEM_ROWS, gemGlint, GEM_ROWS] } },
  sapphire: { idle: { fps: 4, loop: true, frames: [GEM_ROWS, gemGlint, GEM_ROWS, GEM_ROWS] } },
  amethyst: { idle: { fps: 4, loop: true, frames: [gemGlint, GEM_ROWS, GEM_ROWS, GEM_ROWS] } },
  topaz: { idle: { fps: 4, loop: true, frames: [GEM_ROWS, GEM_ROWS, GEM_ROWS, gemGlint] } },
};

// ── What pixelart.ts merges in ───────────────────────────────────────────────

export const LIBRARY_SPRITES = { ...HERO_SPRITES, ...skinSprites, ...HAND_SPRITES };
export const LIBRARY_ANIMATIONS = { ...HERO_ANIMATIONS, ...skinClips, ...HAND_ANIMATIONS };

export const LIBRARY_GROUPS = [
  { id: 'variants', label: 'Player variants', names: ['fire_player', 'hammer_player', 'umbrella_player', ...Object.keys(SKINS), 'fireball', 'thrown_hammer'] },
  { id: 'creatures', label: 'Creatures', names: ['crab', 'owl', 'wisp', 'imp', 'golem', 'mimic', 'beetle', 'snail', 'bee', 'fish'] },
  { id: 'nature', label: 'Nature', names: ['tree', 'pine', 'snowy_pine', 'rock', 'bush', 'cactus', 'flowers', 'toadstools'] },
  { id: 'furnishings', label: 'Furnishings', names: ['crate', 'door', 'lantern', 'banner', 'fence', 'cauldron', 'bomb', 'spikes', 'bookshelf', 'lever', 'signpost'] },
  { id: 'loot', label: 'Loot', names: ['crown', 'ruby', 'emerald', 'sapphire', 'amethyst', 'topaz', 'coin_stack', 'scroll', 'ring', 'amulet', 'goblet', 'money_bag', 'key_ring'] },
  { id: 'food', label: 'Food', names: ['apple', 'cheese', 'drumstick', 'bread', 'pie'] },
] as const;
